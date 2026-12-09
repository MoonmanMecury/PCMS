import { NextRequest } from 'next/server';
import { calculateDimensions, calculatePricing } from '@/lib/tariff-calculator';
import { jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

function computeTariffResponse(
  actualWeightKg: number,
  lengthCm: number,
  widthCm: number,
  heightCm: number,
  declaredValueZmw: number
) {
  if (
    !Number.isFinite(actualWeightKg) || actualWeightKg <= 0 ||
    !Number.isFinite(lengthCm) || lengthCm <= 0 ||
    !Number.isFinite(widthCm) || widthCm <= 0 ||
    !Number.isFinite(heightCm) || heightCm <= 0
  ) {
    return jsonError(
      400,
      'INVALID_DIMENSIONS',
      'actual_weight_kg, length_cm, width_cm, and height_cm must be positive numbers.'
    );
  }

  const dimensions = calculateDimensions(actualWeightKg, lengthCm, widthCm, heightCm);
  const pricing = calculatePricing(dimensions.chargeableWeightKg, Math.max(0, declaredValueZmw || 0));

  return jsonSuccess({
    formula: 'V = (L * W * H) / 5000',
    dimensions,
    pricing,
    currency: 'ZMW'
  });
}

// GET /api/v1/tariffs/calculate?actual_weight_kg=3.5&length_cm=40&width_cm=30&height_cm=20&declared_value_zmw=1500
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  return computeTariffResponse(
    Number(sp.get('actual_weight_kg')),
    Number(sp.get('length_cm')),
    Number(sp.get('width_cm')),
    Number(sp.get('height_cm')),
    Number(sp.get('declared_value_zmw') || 0)
  );
}

// POST /api/v1/tariffs/calculate
export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody<{
    actual_weight_kg?: number;
    length_cm?: number;
    width_cm?: number;
    height_cm?: number;
    declared_value_zmw?: number;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const { actual_weight_kg, length_cm, width_cm, height_cm, declared_value_zmw = 0 } = parsed.body;
  return computeTariffResponse(
    Number(actual_weight_kg),
    Number(length_cm),
    Number(width_cm),
    Number(height_cm),
    Number(declared_value_zmw)
  );
}
