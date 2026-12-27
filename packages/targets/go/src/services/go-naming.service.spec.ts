import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, defaultInitialisms, type ICasingModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { ModelRenameService } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import { GoNamingService } from './go-naming.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const { modelNamingService } = createSdkModelModule(
  createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
  createConfigModule(yamlSourceService),
);
const goNamingService = new GoNamingService(modelNamingService, new ModelRenameService());
const defaultCasing: ICasingModel = { initialisms: defaultInitialisms, overrides: [] };
const v2Context: IGoNamingContext = { casing: defaultCasing, surface: GoSurface.v2 };
const v1Context: IGoNamingContext = { casing: defaultCasing, surface: GoSurface.v1 };

describe('GoNamingService exported names (M5b task 442)', () => {
  it('upper-cases the closed list of initialisms (go-output-observed-v1, "Naming")', () => {
    expect(goNamingService.toExportedName('size_gb', v2Context)).toBe('SizeGB');
    expect(goNamingService.toExportedName('icon_url', v2Context)).toBe('IconURL');
    expect(goNamingService.toExportedName('card_id', v2Context)).toBe('CardID');
    expect(goNamingService.toExportedName('api_key', v2Context)).toBe('APIKey');
    expect(goNamingService.toExportedName('gpu_cpu_ip_sms_pdf_html_mcp', v2Context)).toBe(
      'GPUCPUIPSMSPDFHTMLMCP',
    );
  });

  it('leaves a word outside the closed list as written, whatever the SDK model default is', () => {
    expect(goNamingService.toExportedName('disk_io_bps', v2Context)).toBe('DiskIoBps');
    expect(goNamingService.toExportedName('health_check_tcp', v2Context)).toBe('HealthCheckTcp');
    expect(goNamingService.toExportedName('duration_ms', v2Context)).toBe('DurationMs');
    expect(goNamingService.toExportedName('mdev_uuid', v2Context)).toBe('MdevUuid');
    expect(goNamingService.toExportedName('sdk_ai', v2Context)).toBe('SdkAi');
  });

  it('applies the config casing: an added initialism joins the list, a removed one leaves it', () => {
    const custom: ICasingModel = {
      initialisms: [...defaultInitialisms.filter((word) => word !== 'url'), 'tcp'],
      overrides: [],
    };
    expect(
      goNamingService.toExportedName('health_check_tcp', { casing: custom, surface: GoSurface.v2 }),
    ).toBe('HealthCheckTCP');
    expect(
      goNamingService.toExportedName('icon_url', { casing: custom, surface: GoSurface.v2 }),
    ).toBe('IconUrl');
  });

  it('GH1/GO2: splits a camelCase wire name at its humps so the initialisms apply, keeping a capital run', () => {
    expect(goNamingService.toLocalName('volumeId', v2Context)).toBe('volumeID');
    expect(goNamingService.toExportedName('volumeId', v2Context)).toBe('VolumeID');
    expect(goNamingService.toExportedName('agencyId', v1Context)).toBe('AgencyID');
    expect(goNamingService.toExportedName('fareUrl', v1Context)).toBe('FareURL');
    expect(goNamingService.toExportedName('privateService', v1Context)).toBe('PrivateService');
    expect(goNamingService.toLocalName('agencyID', v1Context)).toBe('agencyID');
    expect(goNamingService.toExportedName('ETag', v2Context)).toBe('ETag');
    expect(goNamingService.toExportedName('URLPath', v2Context)).toBe('URLPath');
  });

  it('GO2: writes a plural id word whole, RouteIDs, StopIDs, PlayerIDs, NetworkClaimIDs, and a bare ids as Ids', () => {
    expect(goNamingService.toExportedName('routeIds', v1Context)).toBe('RouteIDs');
    expect(goNamingService.toExportedName('stopIds', v1Context)).toBe('StopIDs');
    expect(goNamingService.toExportedName('player_ids', v1Context)).toBe('PlayerIDs');
    expect(goNamingService.toExportedName('network_claim_ids', v1Context)).toBe('NetworkClaimIDs');
    expect(goNamingService.toExportedName('staticRouteIds', v2Context)).toBe('StaticRouteIDs');
    expect(goNamingService.toExportedName('ids', v1Context)).toBe('Ids');
    expect(goNamingService.toExportedName('fluids', v1Context)).toBe('Fluids');
    expect(goNamingService.toExportedName('route_ids_for_agency', v1Context)).toBe(
      'RouteIDsForAgency',
    );
    expect(goNamingService.toServiceName(['route_ids_for_agency'], v1Context)).toBe(
      'RouteIDsForAgencyService',
    );
    expect(goNamingService.toServiceConstructorName(['stop_ids_for_agency'], v1Context)).toBe(
      'NewStopIDsForAgencyService',
    );
    expect(goNamingService.toResourceFileStem(['stop_ids_for_agency'], v1Context)).toBe(
      'stopidsforagency',
    );
    expect(goNamingService.toListItemName('nearbyStopIds', v1Context)).toBe('NearbyStopID');
  });

  it('GH1 BuildNewParams#CPUs/#MemoryMB: writes cpus as CPUs and mb as MB, leaving vcpus a word', () => {
    expect(goNamingService.toExportedName('cpus', v2Context)).toBe('CPUs');
    expect(goNamingService.toExportedName('memory_mb', v2Context)).toBe('MemoryMB');
    expect(goNamingService.toExportedName('framebuffer_mb', v2Context)).toBe('FramebufferMB');
    expect(goNamingService.toExportedName('vcpus', v2Context)).toBe('Vcpus');
    expect(goNamingService.toExportedName('allocated_vcpus', v2Context)).toBe('AllocatedVcpus');
    expect(goNamingService.toLocalName('cpus', v2Context)).toBe('cpus');
  });

  it('names a leading create New and a leading retrieve Get on both surfaces (L GetSignals, A GetMetadata)', () => {
    for (const context of [v1Context, v2Context]) {
      expect(goNamingService.toMethodName('create', context)).toBe('New');
      expect(goNamingService.toMethodName('retrieve', context)).toBe('Get');
      expect(goNamingService.toMethodName('create_from_archive', context)).toBe('NewFromArchive');
      expect(goNamingService.toMethodName('retrieve_signals', context)).toBe('GetSignals');
      expect(goNamingService.toMethodName('retrieve_metadata', context)).toBe('GetMetadata');
      expect(goNamingService.toMethodName('recreate', context)).toBe('Recreate');
    }
  });

  it('writes json as JSON on v2 and as Json on v1', () => {
    expect(goNamingService.toExportedName('partial_json', v2Context)).toBe('PartialJSON');
    expect(goNamingService.toExportedName('input_json_delta', v2Context)).toBe('InputJSONDelta');
    expect(goNamingService.toExportedName('json_content', v1Context)).toBe('JsonContent');
  });

  it('does not upper-case jpeg in a property name', () => {
    expect(goNamingService.toExportedName('image_jpeg', v2Context)).toBe('ImageJpeg');
  });

  it('names a local identifier in camelCase and escapes a Go keyword', () => {
    expect(goNamingService.toLocalName('card_id', v2Context)).toBe('cardID');
    expect(goNamingService.toLocalName('type', v2Context)).toBe('type_');
    expect(goNamingService.toLocalName('range', v2Context)).toBe('range_');
  });

  it('names a service, its constructor and its file with no separator', () => {
    expect(goNamingService.toServiceName(['cards'], v2Context)).toBe('CardService');
    expect(goNamingService.toServiceConstructorName(['cards'], v2Context)).toBe('NewCardService');
    expect(goNamingService.toResourceFileStem(['card_balances'], v2Context)).toBe('cardbalance');
  });
});

describe('GoNamingService.toEnumConstantName (M5b task 442)', () => {
  it('drops the separators, capitalises the next letter and keeps digits', () => {
    expect(goNamingService.toEnumConstantName('Model', 'claude-opus-4-6', v2Context)).toBe(
      'ModelClaudeOpus4_6',
    );
    expect(
      goNamingService.toEnumConstantName(
        'MessageEventType',
        'message.delivery_attempted',
        v2Context,
      ),
    ).toBe('MessageEventTypeMessageDeliveryAttempted');
  });

  it('upper-cases JPEG in an enum value', () => {
    expect(
      goNamingService.toEnumConstantName('Base64ImageSourceMediaType', 'image/jpeg', v2Context),
    ).toBe('Base64ImageSourceMediaTypeImageJPEG');
  });

  it('cases a capitalised value as words (L:transaction.go:315@008aeaf)', () => {
    expect(
      goNamingService.toEnumConstantName(
        'CardholderAuthenticationLiabilityShift',
        'TOKEN_AUTHENTICATED',
        v2Context,
      ),
    ).toBe('CardholderAuthenticationLiabilityShiftTokenAuthenticated');
  });

  it('builds the lithic-go v1 name of the three observed digit-leading values (ON-50)', () => {
    expect(goNamingService.toEnumConstantName('ParametersInterval', '7D', v1Context)).toBe(
      'ParametersInterval7D',
    );
    expect(goNamingService.toEnumConstantName('ParametersInterval', '30D', v1Context)).toBe(
      'ParametersInterval30D',
    );
    expect(
      goNamingService.toEnumConstantName('CardNewParamsShippingMethod', '2_DAY', v1Context),
    ).toBe('CardNewParamsShippingMethod2Day');
    expect(
      goNamingService.toEnumConstantName(
        'CardholderAuthenticationLiabilityShift',
        '3DS_AUTHENTICATED',
        v1Context,
      ),
    ).toBe('CardholderAuthenticationLiabilityShift3DSAuthenticated');
  });

  it('joins a digit-ending type name to a digit-leading segment with an underscore', () => {
    expect(goNamingService.toEnumConstantName('Base64', '2_DAY', v1Context)).toBe('Base64_2Day');
  });

  it('refuses every digit-leading value on v2, whose form inserts the property name', () => {
    expect(goNamingService.toEnumConstantName('Interval', '7D', v2Context)).toBeNull();
    expect(goNamingService.toEnumConstantName('Model', 'claude-opus-4-6', v2Context)).toBe(
      'ModelClaudeOpus4_6',
    );
  });

  it('refuses a digit-leading value whose casing no SDK shows, and a value it cannot spell', () => {
    expect(
      goNamingService.toEnumConstantName('CacheControlEphemeralTTL', '5m', v2Context),
    ).toBeNull();
    expect(goNamingService.toEnumConstantName('Interval', '1h', v2Context)).toBeNull();
    expect(goNamingService.toEnumConstantName('Kind', 'a+b', v2Context)).toBeNull();
    expect(goNamingService.toEnumConstantName('Kind', '', v2Context)).toBeNull();
    expect(goNamingService.toEnumConstantName('Kind', '-1', v2Context)).toBeNull();
  });
});
