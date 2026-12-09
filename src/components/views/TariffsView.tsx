'use client';

import React, { useState } from 'react';
import { calculateDimensions, calculatePricing } from '@/lib/tariff-calculator';
import { Card, CardHeader } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { FileSpreadsheet, Calculator, ShieldCheck, Scale } from 'lucide-react';

export const TariffsView: React.FC = () => {
  const [actualWeight, setActualWeight] = useState(3.5);
  const [lengthCm, setLengthCm] = useState(40);
  const [widthCm, setWidthCm] = useState(30);
  const [heightCm, setHeightCm] = useState(20);
  const [declaredValue, setDeclaredValue] = useState(1500);

  const dims = calculateDimensions(actualWeight, lengthCm, widthCm, heightCm);
  const pricing = calculatePricing(dims.chargeableWeightKg, declaredValue);

  return (
    <div className="space-y-6">
      {/* Live Tariff Simulator */}
      <Card variant="default" padding="lg" className="space-y-5">
        <CardHeader
          title="Interactive Volumetric Tariff Simulator"
          subtitle="Live rating preview using approved formula V = (L × W × H) / 5000 (BR-BOK-001)"
          icon={<Calculator className="w-4 h-4" />}
          action={<Badge variant="brand">Divisor: 5000</Badge>}
        />

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Input label="Actual (kg)" type="number" step="0.1" min={0.1} value={actualWeight} onChange={e => setActualWeight(Number(e.target.value) || 0)} />
          <Input label="Length (cm)" type="number" step="1" min={1} value={lengthCm} onChange={e => setLengthCm(Number(e.target.value) || 0)} />
          <Input label="Width (cm)" type="number" step="1" min={1} value={widthCm} onChange={e => setWidthCm(Number(e.target.value) || 0)} />
          <Input label="Height (cm)" type="number" step="1" min={1} value={heightCm} onChange={e => setHeightCm(Number(e.target.value) || 0)} />
          <Input label="Declared (ZMW)" type="number" step="50" min={0} value={declaredValue} onChange={e => setDeclaredValue(Number(e.target.value) || 0)} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="p-4 rounded-xl bg-bg-tertiary/50 border border-border-primary space-y-1">
            <p className="text-[10px] font-bold uppercase text-text-muted flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-brand-primary" /> Weight Rating
            </p>
            <p className="text-xs text-text-secondary">
              Volumetric: <strong className="font-mono text-text-primary">{dims.volumetricWeightKg} kg</strong>
            </p>
            <p className="text-sm font-black font-mono text-brand-primary">
              Chargeable: {dims.chargeableWeightKg} kg
            </p>
          </div>

          <div className="p-4 rounded-xl bg-bg-tertiary/50 border border-border-primary space-y-1">
            <p className="text-[10px] font-bold uppercase text-text-muted flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-info" /> Fee Breakdown
            </p>
            <p className="text-xs text-text-secondary">Base Freight: <strong className="font-mono text-text-primary">K{pricing.baseFreightZmw.toFixed(2)}</strong></p>
            <p className="text-xs text-text-secondary">Insurance (1.5% &gt; K1k): <strong className="font-mono text-text-primary">K{pricing.insuranceFeeZmw.toFixed(2)}</strong></p>
            <p className="text-xs text-text-secondary">VAT (16%): <strong className="font-mono text-text-primary">K{pricing.vatTaxZmw.toFixed(2)}</strong></p>
          </div>

          <div className="p-4 rounded-xl bg-success-bg border border-success-border flex flex-col justify-center">
            <p className="text-[10px] font-bold uppercase text-success-light">Total Payable (ZMW)</p>
            <p className="text-2xl font-black font-mono text-success mt-1">
              ZMW {pricing.totalPayableZmw.toFixed(2)}
            </p>
          </div>
        </div>
      </Card>

      {/* Tariff Schedule Reference */}
      <Card variant="default" padding="lg">
        <CardHeader
          title="Approved Master Tariff Schedule"
          subtitle="Standard domestic counter-to-counter branch tariff rules"
          icon={<FileSpreadsheet className="w-4 h-4" />}
        />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl border border-border-primary bg-bg-primary/40 space-y-1">
            <p className="font-bold text-text-primary">Base Freight Tier (0.5 – 5.0 kg)</p>
            <p className="text-lg font-mono font-black text-brand-primary">ZMW 50.00</p>
            <p className="text-[11px] text-text-muted">Minimum billable weight 0.5 kg rounded to nearest 0.5 kg step (BR-BOK-002).</p>
          </div>
          <div className="p-4 rounded-xl border border-border-primary bg-bg-primary/40 space-y-1">
            <p className="font-bold text-text-primary">Excess Weight Increment (&gt; 5.0 kg)</p>
            <p className="text-lg font-mono font-black text-brand-primary">+ ZMW 10.00 / kg</p>
            <p className="text-[11px] text-text-muted">Applied per additional kilogram above the 5 kg base bracket.</p>
          </div>
          <div className="p-4 rounded-xl border border-border-primary bg-bg-primary/40 space-y-1">
            <p className="font-bold text-text-primary">Insurance &amp; Statutory VAT</p>
            <p className="text-lg font-mono font-black text-brand-primary">1.5% + 16% VAT</p>
            <p className="text-[11px] text-text-muted">1.5% ad-valorem insurance applies when declared value exceeds ZMW 1,000 (BR-BOK-004).</p>
          </div>
        </div>
      </Card>
    </div>
  );
};
