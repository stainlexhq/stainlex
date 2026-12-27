import type { CodeSnippetService } from '@stainlex/writer-kit';

import type { GoConformanceDriver } from '../services/go.conformance-driver.js';
import type { GoWriter } from '../services/go.writer.js';

/**
 * The services the target-go package wires up, handed to the composition root.
 */
export interface IGoModule {
  /** The `go` target writer, to register with the target writer registry. */
  goWriter: GoWriter;
  /** The `go` conformance driver (F20): a `main.go` compiled once per fixture and run as a built binary. */
  goConformanceDriver: GoConformanceDriver;
  /** Renders each method's Go snippet (F36, D173), the README's Usage program around its call. */
  codeSnippetService: CodeSnippetService;
}
