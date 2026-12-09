'use client';

import React, { useRef, useState } from 'react';
import { User, Parcel, PaymentMethod } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { calculateDimensions, calculatePricing } from '@/lib/tariff-calculator';
import { getStoredParcels, saveStoredParcels } from '@/lib/storage';
import { playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import { PackagePlus, Calculator, Printer, CheckCircle2, MapPin, User as UserIcon, Phone, CreditCard, Smartphone, Banknote, AlertTriangle } from 'lucide-react';
import { Card, CardHeader, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';

interface BookingFormProps {
  token: string;
  currentUser: User;
  onParcelCreated: (parcel: Parcel) => void;
}

export const BookingForm: React.FC<BookingFormProps> = ({ currentUser, token, onParcelCreated }) => {
  // Destination Branch (excluding origin branch per BR-BOK-006)
  const availableDestinations = BRANCHES.filter(b => b.id !== currentUser.homeBranchId);
  const [destBranchId, setDestBranchId] = useState(availableDestinations[0]?.id || '');

  // Form State
  const [senderName, setSenderName] = useState('');
  const [senderPhone, setSenderPhone] = useState('+260 ');

  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('+260 ');

  const [goodsDescription, setGoodsDescription] = useState('');
  const [declaredValue, setDeclaredValue] = useState<number>(500);
  const [isFragile, setIsFragile] = useState(false);
  const [isPerishable, setIsPerishable] = useState(false);
  const [specialNotes, setSpecialNotes] = useState('');

  // Physical Dimensions
  const [actualWeight, setActualWeight] = useState<number>(2.0);
  const [lengthCm, setLengthCm] = useState<number>(30);
  const [widthCm, setWidthCm] = useState<number>(20);
  const [heightCm, setHeightCm] = useState<number>(15);

  // Payment Capture (FR-FIN-001)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [paymentRef, setPaymentRef] = useState('');
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [receipt, setReceipt] = useState<{key: string; number: string} | null>(null);
  const [delivery, setDelivery] = useState('');
  const [sending, setSending] = useState(false);
  const draft = useRef({ fingerprint: '', key: '' });

  async function request<T>(path: string, body?: unknown, key?: string): Promise<T> {
    const response = await fetch('/api/v1/' + path, {
      method: body === undefined ? 'GET' : 'POST', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(key ? {'Idempotency-Key':key} : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'The server could not complete this request.');
    return result.data;
  }

  async function deliver(key: string) {
    setSending(true);
    try {
      await request('receipts/' + key + '/whatsapp', {});
      setDelivery('WhatsApp accepted the receipt.');
    } catch (cause) {
      setDelivery(cause instanceof Error ? cause.message : 'WhatsApp delivery unavailable.');
    } finally { setSending(false); }
  }

  // Validation & Status
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Live Calculations (BR-BOK-001, BR-BOK-002, BR-BOK-004)
  const dimensions = calculateDimensions(actualWeight, lengthCm, widthCm, heightCm);
  const pricing = calculatePricing(dimensions.chargeableWeightKg, declaredValue);

  const originBranch = BRANCHES.find(b => b.id === currentUser.homeBranchId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Validation
    if (!senderName.trim()) {
      playErrorBuzzer();
      setErrorMessage('Sender Full Name is required.');
      return;
    }
    if (senderPhone.trim().length < 10) {
      playErrorBuzzer();
      setErrorMessage('Valid Sender Mobile Phone (+260...) is required.');
      return;
    }
    if (!recipientName.trim()) {
      playErrorBuzzer();
      setErrorMessage('Enter the collector’s full name.');
      return;
    }
    if (recipientPhone.trim().length < 10) {
      playErrorBuzzer();
      setErrorMessage('Enter the collector’s mobile phone number.');
      return;
    }
    if (!goodsDescription.trim()) {
      playErrorBuzzer();
      setErrorMessage('Description of goods is required.');
      return;
    }
    if ((paymentMethod === 'MOBILE_MONEY' || paymentMethod === 'POS_CARD') && !paymentRef.trim()) {
      playErrorBuzzer();
      setErrorMessage(`External Reference is mandatory for ${paymentMethod} payment.`);
      return;
    }

    setIsSubmitting(true);

    try {
      const booking = {
        destination_branch_id: destBranchId, sender: {full_name:senderName.trim(),phone:senderPhone.trim()},
        recipient:{full_name:recipientName.trim(),phone:recipientPhone.trim()},
        dimensions:{ actual_weight_kg:actualWeight,length_cm:lengthCm,width_cm:widthCm,height_cm:heightCm },
        goods_description:goodsDescription,declared_value_zmw:declaredValue,is_fragile:isFragile,is_perishable:isPerishable,
        special_handling_notes:specialNotes,
      };
      const fingerprint = JSON.stringify(booking);
      if (draft.current.fingerprint !== fingerprint) draft.current = {fingerprint,key:crypto.randomUUID()};
      const shift = await request<{open_shift: unknown}>('finance/shifts/open');
      if (!shift.open_shift) await request('finance/shifts/open', {opening_float_zmw:0});
      const registered = await request<{parcel_id:string;tracking_reference:string;calculations:{total_payable_zmw:number}}>(
        'parcels/register', booking, draft.current.key);
      const paid = await request<{receipt_number:string;receipt_key:string}>('finance/payments', {
        parcel_id:registered.parcel_id,payment_method:paymentMethod,amount_tendered_zmw:registered.calculations.total_payable_zmw,
        external_transaction_reference:paymentRef,
      }, draft.current.key);
      const trackingReference = registered.tracking_reference;
      const receiptNumber = paid.receipt_number;
      setReceipt({key:paid.receipt_key,number:receiptNumber});
      setDelivery('');

      const newParcel: Parcel = {
        id: registered.parcel_id,
        trackingReference,
        originBranchId: currentUser.homeBranchId,
        destinationBranchId: destBranchId,
        currentCustodyBranchId: currentUser.homeBranchId,
        currentStatus: 'READY_FOR_DISPATCH',
        currentCustodyHolderType: 'BRANCH_STAGING',
        currentCustodyHolderId: 'OUTBOUND-STAGE',

        senderName: senderName.trim(),
        senderPhone: senderPhone.trim(),

        recipientName: recipientName.trim(),
        recipientPhone: recipientPhone.trim(),

        goodsDescription: goodsDescription.trim(),
        declaredValueZmw: Number(declaredValue) || 0,
        isFragile,
        isPerishable,
        specialHandlingNotes: specialNotes.trim() || undefined,

        dimensions,
        pricing,

        paymentStatus: 'PAID',
        paymentMethod,
        paymentReference: paymentRef.trim() || undefined,
        paymentReceiptNumber: receiptNumber,

        bookingTimestamp: new Date().toISOString(),
        lastUpdatedTimestamp: new Date().toISOString()
      };

      // Persist to store
      const currentParcels = getStoredParcels();
      saveStoredParcels([newParcel, ...currentParcels.filter(p => p.id !== newParcel.id)]);
      if (sendWhatsApp) await deliver(paid.receipt_key);
      setSendWhatsApp(false);
      draft.current = {fingerprint:'',key:''};

      // Play success chime (NFR-USE-002)
      playSuccessChime();

      // Notify parent to open waybill print modal
      onParcelCreated(newParcel);

      // Reset form
      setSenderName('');
      setSenderPhone('+260 ');
      setRecipientName('');
      setRecipientPhone('+260 ');
      setGoodsDescription('');
      setPaymentRef('');
      setSpecialNotes('');
    } catch (cause) {
      playErrorBuzzer();
      setErrorMessage(cause instanceof Error ? cause.message : 'Unable to complete booking.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card variant="default" padding="lg" className="w-full">
      <CardHeader
        title="New Parcel Booking Intake"
        subtitle="Capture dimensions, compute volumetric tariff, and issue waybill"
        icon={<PackagePlus className="w-5 h-5" />}
        iconColor="brand"
        action={
          <Badge variant="brand" size="sm" className="font-mono">
            Divisor: 5000
          </Badge>
        }
      />

      {errorMessage && (
        <div className="mb-6 p-3 bg-error-bg border border-error-border text-error-light text-[11px] rounded-xl flex items-center gap-2 animate-shake" role="alert">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {receipt && <div className="mb-5 rounded-xl border border-border-primary p-4" role="status">
        <strong>Payment receipt {receipt.number}</strong>
        <p><a className="underline" href={'/api/v1/receipts/'+receipt.key+'/pdf'} target="_blank" rel="noreferrer">Open PDF receipt</a></p>
        {delivery && <p>{delivery}</p>}
        {delivery && delivery !== 'WhatsApp accepted the receipt.' && <button type="button" disabled={sending} onClick={() => deliver(receipt.key)} className="underline">Retry WhatsApp receipt</button>}
      </div>}
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Routing Selection */}
        <Card variant="filled" padding="md" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Input
                label="Origin Branch"
                value={originBranch?.name || 'Home Branch'}
                disabled
                leftIcon={<MapPin className="w-4 h-4" />}
                hint="Locked to your assigned branch"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-text-secondary uppercase tracking-wider mb-1">
                Destination Branch *
              </label>
              <select
                value={destBranchId}
                onChange={(e) => setDestBranchId(e.target.value)}
                className="w-full bg-bg-input border border-border-primary rounded-xl text-text-primary placeholder:text-text-muted focus:border-border-focus focus:ring-2 focus:ring-border-focus/20 focus:outline-none disabled:bg-bg-tertiary disabled:text-text-muted disabled:cursor-not-allowed transition-all duration-150 py-2.5 px-4 text-xs font-mono"
              >
                {availableDestinations.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.city}) — {b.code}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Card>

        {/* Sender & Recipient Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Sender Details */}
          <Card variant="filled" padding="md" className="space-y-4">
            <div className="flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-brand-primary" />
              <h3 className="text-xs font-bold uppercase text-text-secondary tracking-wider">Sender Information</h3>
            </div>

            <Input
              label="Sender Full Name *"
              placeholder="e.g. Mwamba Mwila"
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              required
              leftIcon={<UserIcon className="w-4 h-4" />}
            />

            <Input
              label="Mobile Phone *"
              placeholder="+260 97X XXXXXX"
              value={senderPhone}
              onChange={(e) => setSenderPhone(e.target.value)}
              required
              type="tel"
              leftIcon={<Phone className="w-4 h-4" />}
            />
          </Card>

          {/* Recipient Details */}
          <Card variant="filled" padding="md" className="space-y-4">
            <div className="flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-brand-primary" />
              <h3 className="text-xs font-bold uppercase text-brand-primary tracking-wider">Collector details</h3>
            </div>

            <Input
              label="Collector name"
              placeholder="e.g. Chileshe Mulenga"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              required
              leftIcon={<UserIcon className="w-4 h-4" />}
            />

            <Input
              label="Collector phone number"
              placeholder="+260 96X XXXXXX"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              required
              type="tel"
              leftIcon={<Phone className="w-4 h-4" />}
              hint="OTP will be sent to this number for collection verification"
            />

          </Card>
        </div>

        {/* Commodity and Dimensions Grid */}
        <Card variant="filled" padding="md" className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Item details */}
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase text-text-secondary tracking-wider flex items-center gap-2">
                <Banknote className="w-4 h-4 text-brand-primary" />
                <span>Cargo Description</span>
              </h3>

              <Input
                label="Description of Contents *"
                placeholder="e.g. Electrical equipment, textiles, books"
                value={goodsDescription}
                onChange={(e) => setGoodsDescription(e.target.value)}
                required
              />

              <Input
                label="Declared Value (ZMW)"
                type="number"
                min="0"
                step="50"
                value={declaredValue}
                onChange={(e) => setDeclaredValue(Number(e.target.value))}
                leftIcon={<Banknote className="w-4 h-4" />}
                hint={declaredValue > 1000 ? 'Values > K1,000 incur 1.5% ad-valorem insurance fee (BR-BOK-004)' : 'Values > K1,000 incur 1.5% ad-valorem insurance fee'}
              />

              <div className="flex gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFragile}
                    onChange={(e) => setIsFragile(e.target.checked)}
                    className="rounded text-brand-500 focus:ring-brand-400 w-4 h-4 border-border-primary bg-bg-input"
                  />
                  <span>Fragile Item</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPerishable}
                    onChange={(e) => setIsPerishable(e.target.checked)}
                    className="rounded text-brand-500 focus:ring-brand-400 w-4 h-4 border-border-primary bg-bg-input"
                  />
                  <span>Perishable Item</span>
                </label>
              </div>

              <Input
                label="Special Handling Notes"
                placeholder="Additional instructions for handling..."
                value={specialNotes}
                onChange={(e) => setSpecialNotes(e.target.value)}
                leftIcon={<AlertTriangle className="w-4 h-4" />}
              />
            </div>

            {/* Physical Measurements & Live Rating */}
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase text-brand-primary tracking-wider flex items-center gap-2">
                <Calculator className="w-4 h-4" />
                <span>Dimensions &amp; Weight Rating</span>
              </h3>

              <div className="grid grid-cols-4 gap-3">
                <Input
                  label="Actual (kg)"
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={actualWeight}
                  onChange={(e) => setActualWeight(Number(e.target.value))}
                  className="text-center"
                />
                <Input
                  label="L (cm)"
                  type="number"
                  min="1"
                  value={lengthCm}
                  onChange={(e) => setLengthCm(Number(e.target.value))}
                  className="text-center"
                />
                <Input
                  label="W (cm)"
                  type="number"
                  min="1"
                  value={widthCm}
                  onChange={(e) => setWidthCm(Number(e.target.value))}
                  className="text-center"
                />
                <Input
                  label="H (cm)"
                  type="number"
                  min="1"
                  value={heightCm}
                  onChange={(e) => setHeightCm(Number(e.target.value))}
                  className="text-center"
                />
              </div>

              {/* Live Calculation Output Card */}
              <div className="bg-brand-primary/10 border border-brand-primary/30 rounded-xl p-4 flex flex-col md:flex-row justify-between items-center gap-4 text-xs">
                <div className="text-center md:text-left">
                  <span className="text-[10px] text-text-muted block">Volumetric Weight</span>
                  <span className="font-mono text-text-secondary text-lg">{dimensions.volumetricWeightKg} kg</span>
                </div>
                <div className="text-center md:text-right flex-1">
                  <span className="text-[10px] text-brand-primary font-bold block uppercase tracking-wider">Chargeable Weight</span>
                  <span className="font-mono text-2xl font-black text-brand-primary">{dimensions.chargeableWeightKg} kg</span>
                </div>
              </div>
            </div>
          </div>
        </Card>

        {/* Payment & Settlement Card (FR-FIN-001) */}
        <Card variant="outlined" padding="md" className="space-y-4">
          <h3 className="text-xs font-bold uppercase text-text-secondary tracking-wider flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-brand-primary" />
            <span>Counter Payment Recording</span>
          </h3>

          <div className="flex flex-wrap gap-3">
            {(['CASH', 'MOBILE_MONEY', 'POS_CARD'] as PaymentMethod[]).map((mode) => (
              <Button
                key={mode}
                type="button"
                variant={paymentMethod === mode ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setPaymentMethod(mode)}
                leftIcon={
                  mode === 'CASH' ? <Banknote className="w-4 h-4" /> :
                  mode === 'MOBILE_MONEY' ? <Smartphone className="w-4 h-4" /> :
                  <CreditCard className="w-4 h-4" />
                }
              >
                {mode.replace('_', ' ')}
              </Button>
            ))}
          </div>

          {paymentMethod !== 'CASH' && (
            <Input
              label={`${paymentMethod} Transaction Reference / Slip # *`}
              placeholder={`Enter ${paymentMethod} reference number`}
              value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)}
              required
              leftIcon={paymentMethod === 'MOBILE_MONEY' ? <Smartphone className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
              hint="Unique 60-day external reference check applied"
            />
          )}

          {/* Pricing Total Summary */}
          <div className="pt-4 border-t border-border-primary">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2 text-[11px] text-text-secondary">
                <div className="flex justify-between">
                  <span>Base Freight</span>
                  <span className="font-mono text-text-secondary">K{pricing.baseFreightZmw.toFixed(2)}</span>
                </div>
                {pricing.insuranceFeeZmw > 0 && (
                  <div className="flex justify-between">
                    <span>Insurance (1.5% ad-valorem)</span>
                    <span className="font-mono text-brand-primary">K{pricing.insuranceFeeZmw.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>VAT (16%)</span>
                  <span className="font-mono text-text-secondary">K{pricing.vatTaxZmw.toFixed(2)}</span>
                </div>
              </div>

              <div className="text-right md:text-left">
                <span className="text-[10px] text-text-muted uppercase tracking-widest block">Total Payable</span>
                <span className="text-2xl font-black text-brand-primary font-mono">ZMW {pricing.totalPayableZmw.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </Card>

        {/* Submit Action */}
        <label className="flex items-center gap-3 rounded-xl border border-border-primary p-4">
          <input type="checkbox" checked={sendWhatsApp} onChange={e => setSendWhatsApp(e.target.checked)} />
          <span>Send the payment receipt by WhatsApp to the sender {senderPhone.trim().length > 5 ? '(' + senderPhone.trim() + ')' : ''}</span>
        </label>
        <p className="text-xs text-text-secondary">Completing registration records payment. If needed, a cashier shift opens with a zero opening float.</p>
        <CardFooter className="pt-6">
          <Button
            type="submit"
            size="lg"
            fullWidth={true}
            disabled={isSubmitting}
            leftIcon={<CheckCircle2 className="w-5 h-5" />}
            rightIcon={<Printer className="w-5 h-5" />}
          >
            Complete Booking &amp; Print Waybill
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
};
