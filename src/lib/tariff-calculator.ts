import { ParcelDimensions, ParcelPricing } from '@/types';

/**
 * Calculates Volumetric Weight and Chargeable Weight per BR-BOK-001 & BR-BOK-002
 * Formula: V = (L * W * H) / 5000
 * Chargeable Weight = max(Actual, V), rounded up to nearest 0.5 kg, minimum 0.5 kg.
 */
export function calculateDimensions(
  actualWeightKg: number,
  lengthCm: number,
  widthCm: number,
  heightCm: number
): ParcelDimensions {
  const safeActual = Math.max(0.1, actualWeightKg || 0);
  const safeLength = Math.max(1, lengthCm || 0);
  const safeWidth = Math.max(1, widthCm || 0);
  const safeHeight = Math.max(1, heightCm || 0);

  // Volumetric formula
  const rawVolumetric = (safeLength * safeWidth * safeHeight) / 5000;
  const volumetricWeightKg = Number(rawVolumetric.toFixed(2));

  // Determine greater of actual or volumetric
  const rawChargeable = Math.max(safeActual, rawVolumetric);

  // Round up to nearest 0.5 kg increment (minimum 0.5 kg)
  const steppedChargeable = Math.ceil(rawChargeable * 2) / 2;
  const chargeableWeightKg = Math.max(0.5, Number(steppedChargeable.toFixed(2)));

  return {
    actualWeightKg: Number(safeActual.toFixed(2)),
    lengthCm: Number(safeLength.toFixed(1)),
    widthCm: Number(safeWidth.toFixed(1)),
    heightCm: Number(safeHeight.toFixed(1)),
    volumetricWeightKg,
    chargeableWeightKg
  };
}

/**
 * Computes standard tariff charges, insurance, and VAT per BR-BOK-004 & BR-FIN-001
 * Base rate: K50 for up to 5kg, K10 per additional kg.
 * Ad-valorem transit insurance: 1.5% for declared value > ZMW 1,000.
 * Standard VAT: 16% on freight charges.
 */
export function calculatePricing(
  chargeableWeightKg: number,
  declaredValueZmw: number
): ParcelPricing {
  // Base rate calculation
  let baseFreightZmw = 50.00;
  if (chargeableWeightKg > 5.0) {
    const extraKg = Math.ceil(chargeableWeightKg - 5.0);
    baseFreightZmw += extraKg * 10.00;
  }

  // Insurance calculation (BR-BOK-004)
  let insuranceFeeZmw = 0.00;
  if (declaredValueZmw > 1000.0) {
    insuranceFeeZmw = Number((declaredValueZmw * 0.015).toFixed(2));
  }

  // VAT (16% on base freight)
  const vatTaxZmw = Number((baseFreightZmw * 0.16).toFixed(2));

  const totalPayableZmw = Number((baseFreightZmw + insuranceFeeZmw + vatTaxZmw).toFixed(2));

  return {
    baseFreightZmw: Number(baseFreightZmw.toFixed(2)),
    insuranceFeeZmw: Number(insuranceFeeZmw.toFixed(2)),
    vatTaxZmw: Number(vatTaxZmw.toFixed(2)),
    totalPayableZmw: Number(totalPayableZmw.toFixed(2))
  };
}
