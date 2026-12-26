// How the CLI's requests reach the scripted server: through an HTTPS proxy the driver sets in the CLI's
// environment, as a company network does. The CLI keeps asking for the API's own addresses, so the driver
// sees which one it chose, and an address the API sends it, such as a next page, works too.

package main

import (
	"bufio"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// originProxy records every origin the CLI asks for, passes a conformance host on to the scripted server,
// and refuses any other without reaching the network.
type originProxy struct {
	listener        net.Listener
	server          string // the scripted server's host and port
	suffix          string // what the name of every conformance host ends in
	certificate     tls.Certificate
	certificatePath string
	report          *driverReport
	mutex           sync.Mutex
	tunnels         sync.WaitGroup
}

// startProxy starts the proxy, with a certificate for the conformance hosts that only this run has.
func startProxy(input driverInput, runDirectory string, report *driverReport) (*originProxy, error) {
	server, err := url.Parse(input.ServerOrigin)
	if err != nil {
		return nil, err
	}
	proxy := &originProxy{server: server.Host, suffix: input.FixtureHostSuffix, certificatePath: filepath.Join(runDirectory, "certificate.pem"), report: report}
	if err := proxy.createCertificate(); err != nil {
		return nil, err
	}
	if proxy.listener, err = net.Listen("tcp", "127.0.0.1:0"); err != nil {
		return nil, err
	}
	go proxy.accept()
	return proxy, nil
}

// createCertificate makes the certificate, and writes it where the CLI reads it as a trusted root.
func (p *originProxy) createCertificate() error {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	template := &x509.Certificate{
		SerialNumber:          big.NewInt(1),
		DNSNames:              []string{"*" + p.suffix},
		NotBefore:             time.Now().Add(-time.Hour),
		NotAfter:              time.Now().Add(time.Hour),
		KeyUsage:              x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		IsCA:                  true,
		BasicConstraintsValid: true,
	}
	encoded, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return err
	}
	p.certificate = tls.Certificate{Certificate: [][]byte{encoded}, PrivateKey: key}
	return os.WriteFile(p.certificatePath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: encoded}), 0o644)
}

// environment returns the variables that send the CLI's requests here, as a user behind a proxy sets them.
// GODEBUG makes SSL_CERT_FILE count outside Linux too, where Go reads it from 1.27 on.
func (p *originProxy) environment() []string {
	address := "http://" + p.listener.Addr().String()
	return []string{
		"HTTPS_PROXY=" + address,
		"HTTP_PROXY=" + address,
		"SSL_CERT_FILE=" + p.certificatePath,
		"GODEBUG=x509sslcertoverrideplatform=1",
	}
}

func (p *originProxy) accept() {
	for {
		connection, err := p.listener.Accept()
		if err != nil {
			return
		}
		p.tunnels.Add(1)
		go func() {
			defer p.tunnels.Done()
			defer connection.Close()
			p.serve(connection)
		}()
	}
}

// close stops the proxy, once every connection of a CLI that has ended is closed.
func (p *originProxy) close() {
	_ = p.listener.Close()
	p.tunnels.Wait()
}

// serve answers one CONNECT, or refuses the request.
func (p *originProxy) serve(connection net.Conn) {
	request, err := http.ReadRequest(bufio.NewReader(connection))
	if err != nil {
		return
	}
	origin := "https://" + strings.TrimSuffix(request.Host, ":443")
	if request.Method != http.MethodConnect {
		origin = "http://" + request.Host
	}
	if !p.record(origin, request) {
		_, _ = io.WriteString(connection, "HTTP/1.1 403 Refused by the conformance driver\r\nContent-Length: 0\r\n\r\n")
		return
	}
	upstream, err := net.Dial("tcp", p.server)
	if err != nil {
		return
	}
	defer upstream.Close()
	if _, err := io.WriteString(connection, "HTTP/1.1 200 Connection established\r\n\r\n"); err != nil {
		return
	}
	// Only HTTP/1.1 is offered, which the scripted server speaks.
	client := tls.Server(connection, &tls.Config{Certificates: []tls.Certificate{p.certificate}, NextProtos: []string{"http/1.1"}})
	p.join(client, connection, upstream)
}

// record notes the origin a request is for, and tells whether it may pass.
func (p *originProxy) record(origin string, request *http.Request) bool {
	isPassed := request.Method == http.MethodConnect && strings.HasSuffix(strings.TrimSuffix(request.Host, ":443"), p.suffix)
	p.mutex.Lock()
	defer p.mutex.Unlock()
	if !slices.Contains(p.report.RequestedOrigins, origin) {
		p.report.RequestedOrigins = append(p.report.RequestedOrigins, origin)
	}
	if !isPassed && !slices.Contains(p.report.RefusedOrigins, origin) {
		p.report.RefusedOrigins = append(p.report.RefusedOrigins, origin)
	}
	return isPassed
}

// join passes bytes both ways until either side closes, and closes the other the same way: a connection the
// server resets is reset for the CLI too.
func (p *originProxy) join(client *tls.Conn, connection net.Conn, upstream net.Conn) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = io.Copy(upstream, client)
		_ = upstream.Close()
	}()
	_, err := io.Copy(client, upstream)
	if err != nil && !errors.Is(err, net.ErrClosed) {
		if socket, ok := connection.(*net.TCPConn); ok {
			_ = socket.SetLinger(0)
		}
		_ = connection.Close()
	}
	_ = client.Close()
	<-done
}
