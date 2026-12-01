// src/services/index.ts: the one place the app gets its services from.
// A factory, called once when the app starts: the mock or the real v2 services.
import type { CareVaultServices } from '../contract/services';
import { createMockServicesV2 } from '../ui/mock/v2/createMockServicesV2';
import { createRealServicesV2 } from '../core/v2/createRealServicesV2';

const useMock = import.meta.env.VITE_USE_MOCK === 'true';

export function createServicesV2(): CareVaultServices {
  return useMock ? createMockServicesV2() : createRealServicesV2();
}
