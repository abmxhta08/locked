import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Button, Input } from './ui';

const hints = new Map();
hints.set(DecodeHintType.POSSIBLE_FORMATS, [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
]);

export function BarcodeScanner({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const done = useRef(false);

  useEffect(() => {
    let controls: IScannerControls | undefined;
    let cancelled = false;
    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
    reader
      .decodeFromConstraints({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }, videoRef.current!, (result) => {
        if (result && !done.current) {
          done.current = true;
          navigator.vibrate?.(60);
          controls?.stop();
          onCode(result.getText());
        }
      })
      .then((c) => {
        controls = c;
        if (cancelled) c.stop();
      })
      .catch((e) => setError(e?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in your browser settings, or type the barcode below.' : 'Camera not available. Type the barcode below.'));
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [onCode]);

  return (
    <div className="flex flex-col gap-3">
      {!error ? (
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black">
          <video ref={videoRef} className="size-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-accent/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          <div className="absolute inset-x-0 bottom-2 text-center text-xs text-white/80">Point at the barcode</div>
        </div>
      ) : (
        <div className="rounded-xl bg-surface-2 p-3 text-sm text-muted">{error}</div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.replace(/\D/g, '').length >= 6) onCode(manual.replace(/\D/g, ''));
        }}
      >
        <Input inputMode="numeric" placeholder="Or type barcode number" value={manual} onChange={(e) => setManual(e.target.value)} />
        <Button type="submit" variant="secondary">
          Look up
        </Button>
      </form>
    </div>
  );
}
