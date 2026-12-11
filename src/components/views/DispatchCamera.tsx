'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';

export function DispatchCamera({ scan, close }: { scan: (code: string) => void; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const callback = useRef(scan);
  useEffect(() => { callback.current = scan; }, [scan]);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState('');
  const [message, setMessage] = useState('Starting camera…');
  useEffect(() => {
    const preview = video.current!;
    let closed = false;
    let stop: (() => void) | undefined;
    let stream: MediaStream | undefined;
    let last = '', seen = 0;
    async function start() {
      try {
        if (!isSecureContext || !navigator.mediaDevices) throw Error('Camera scanning needs HTTPS or localhost.');
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'), import('@zxing/library'),
        ]);
        if (closed) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: device
          ? { deviceId: { exact: device } } : { facingMode: { ideal: 'environment' } } });
        if (closed) { stream.getTracks().forEach(track => track.stop()); return; }
        const reader = new BrowserMultiFormatReader(new Map([
          [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128]],
        ]));
        const controls = await reader.decodeFromStream(stream, preview, result => {
          if (closed || !result) return;
          const code = result.getText().trim();
          const now = performance.now();
          const duplicate = code === last && now - seen < 1300;
          last = code;
          seen = now;
          if (code && !duplicate) callback.current(code);
        });
        if (closed) { controls.stop(); return; }
        stop = () => controls.stop();
        setMessage('Align the label inside the frame.');
        const cameras = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (!closed) setDevices(cameras.filter(camera => camera.kind === 'videoinput'));
      } catch (error) {
        stream?.getTracks().forEach(track => track.stop());
        if (!closed) setMessage(error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Camera permission denied. Use the parcel reference field.' : 'Camera unavailable. Use the parcel reference field. ' + (error as Error).message);
      }
    }
    void start();
    return () => { closed = true; stop?.(); stream?.getTracks().forEach(track => track.stop()); };
  }, [device]);

  return <section className="space-y-2" aria-label="Camera scanner">
    <div className="relative mx-auto aspect-video max-w-md overflow-hidden rounded-lg bg-black">
      <video ref={video} playsInline muted className="h-full w-full object-contain" />
      <div className="pointer-events-none absolute inset-[22%] rounded-lg border-2 border-white" />
    </div>
    <p role="status" className="text-sm">{message}</p>
    {devices.length > 1 && <label>Camera <select value={device} onChange={event => setDevice(event.target.value)} className="bg-bg-input p-2">
      <option value="">Automatic</option>
      {devices.map((camera, index) => <option key={camera.deviceId} value={camera.deviceId}>{camera.label || 'Camera ' + (index + 1)}</option>)}
    </select></label>}
    <Button type="button" variant="secondary" onClick={close}>Close camera</Button>
  </section>;
}
