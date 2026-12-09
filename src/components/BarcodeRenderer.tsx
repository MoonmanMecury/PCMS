'use client';

import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';

interface BarcodeRendererProps {
  value: string;
  type?: 'barcode' | 'qr' | 'both';
  width?: number;
  height?: number;
  showText?: boolean;
}

export const BarcodeRenderer: React.FC<BarcodeRendererProps> = ({
  value,
  type = 'barcode',
  width = 2,
  height = 50,
  showText = true
}) => {
  const barcodeRef = useRef<SVGSVGElement>(null);
  const qrRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if ((type === 'barcode' || type === 'both') && barcodeRef.current && value) {
      try {
        JsBarcode(barcodeRef.current, value, {
          format: 'CODE128',
          width,
          height,
          displayValue: showText,
          fontSize: 14,
          margin: 4,
          background: '#ffffff',
          lineColor: '#000000'
        });
      } catch {
        // Fallback for barcode error
      }
    }

    if ((type === 'qr' || type === 'both') && qrRef.current && value) {
      try {
        QRCode.toCanvas(qrRef.current, value, {
          width: height * 1.5,
          margin: 1,
          color: {
            dark: '#000000',
            light: '#ffffff'
          }
        });
      } catch {
        // Fallback for QR error
      }
    }
  }, [value, type, width, height, showText]);

  return (
    <div className="flex flex-col items-center gap-2">
      {(type === 'barcode' || type === 'both') && (
        <svg ref={barcodeRef} className="max-w-full" />
      )}
      {(type === 'qr' || type === 'both') && (
        <canvas ref={qrRef} className="max-w-full" />
      )}
    </div>
  );
};
