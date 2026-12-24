import { CloudUpload } from 'lucide-react';
import { Button } from './Button';
import { CloudNotice } from './CloudNotice';
import { PreparePhoto } from './PreparePhoto';

export interface CloudConsentPanelProps {
  sending: boolean;
  sendingMessage: string;
  /**
   * Absent when the server has no cloud reader: only a retake or typing it in is offered. For a
   * photo it gets the image the person prepared and agreed to send.
   */
  onSend?: (image?: Blob) => void;
  onManual: () => void;
  /** Offered for photos: take a clearer one instead. */
  onRetake?: () => void;
  /** A photo: it is cropped and covered on the device before anything is sent. */
  photo?: Blob | null;
  /** Label of the typing choice; "Enter by hand" by default. */
  manualLabel?: string;
}

/**
 * Asked when on-device reading is too poor (UI spec 4.4 step 3). Consent is per document: nothing
 * leaves the device until "Send this page" (or, for a photo, "Send this image") is pressed.
 */
export function CloudConsentPanel({ sending, sendingMessage, onSend, onManual, onRetake, photo, manualLabel = 'Enter by hand' }: CloudConsentPanelProps) {
  const preparing = !!onSend && !!photo;
  return (
    <section aria-labelledby="consent-title">
      <CloudUpload aria-hidden className="size-8 text-blue-ink" />
      <h2 id="consent-title" className="mt-3 font-sans text-card-sm font-semibold md:text-card">
        {preparing ? 'This photo is hard to read on the device. Send a covered copy to the cloud reader?'
          : onSend ? 'This page is hard to read on the device. Send this one page to the cloud reader?' : 'This page is hard to read on the device.'}
      </h2>
      <p className="mt-3 text-ink-2">
        {preparing
          ? 'The cloud reader can read handwriting. First crop the photo to the medicines and cover the patient’s name, phone number and address: only the image you see in step 3 is sent. Every value it reads is marked for you to check against the photo.'
          : onSend
            ? 'Only this page is sent, to read the text. Nothing else from this device goes with it. Every value it reads is marked for you to check.'
            : 'Cloud reading is not set up on this server, so nothing was sent. The reader on this device reads printed English only: for handwriting or another language, type in the details, or try a clearer photo of printed text.'}
      </p>
      {preparing && <PreparePhoto photo={photo} sending={sending} onSend={(image) => onSend(image)} />}
      {sending && <CloudNotice message={sendingMessage} className="mt-4 rounded-panel" />}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {onSend && !photo && (
          <Button onClick={() => onSend()} loading={sending}>
            Send this page
          </Button>
        )}
        {onRetake && (
          <Button variant="secondary" onClick={onRetake} disabled={sending}>
            Retake the photo
          </Button>
        )}
        <Button variant="secondary" onClick={onManual} disabled={sending}>
          {manualLabel}
        </Button>
      </div>
    </section>
  );
}
