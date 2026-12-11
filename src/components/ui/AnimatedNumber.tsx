'use client';
import NumberFlow from '@number-flow/react';

const currencyFormat = { style: 'currency', currency: 'ZMW', currencyDisplay: 'code' } as const;
const timing = { duration: 340, easing: 'ease-out' };
export function AnimatedNumber({ value, currency = false }: { value: number; currency?: boolean }) {
  return <NumberFlow className="tabular-nums" locales="en-ZM" value={currency ? value / 100 : value}
    format={currency ? currencyFormat : undefined} transformTiming={timing} respectMotionPreference />;
}
