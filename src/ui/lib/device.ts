// Keeping the records on this device: asking the browser not to clear them, and the iPhone case.
import type { CareVaultServices } from '../../contract/services';

/**
 * Asks the browser to keep this site's data when space runs low, once there is a record to keep.
 * A browser that cannot answer, or says no, changes nothing: Settings shows the state.
 */
export async function keepRecords(services: CareVaultServices): Promise<void> {
  try {
    if ((await services.device.storage()).persisted === false) await services.device.keepStorage();
  } catch {
    // Only a request: the record is saved either way.
  }
}

/** An iPhone or iPad browser tab. iPadOS calls itself a Mac, but a Mac has no touch screen. */
export function isIosTab(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { standalone?: boolean } = navigator): boolean {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return ios && nav.standalone !== true;
}
