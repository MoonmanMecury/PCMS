import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { authenticateRequest, hashPassword } from '@/lib/server/auth';
import { allPayments, generateDraft, billingSuspended, createBillingLedger, effectiveDueAt, invoiceBalance, invoiceCreditCapacity, invoiceRefundDue, invoiceStatus, issueInvoice, lusakaPeriod,
  reconcileBillingAccount, reviewPayment, type BillingLedger, setLencoConfig, submitPartialPayment, reviewPartialPayment, openDispute, resolveDispute, voidInvoice, setTenantActive } from '@/lib/server/billing-ledger';
import { databaseRoute, db } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

async function billingAccess(req: NextRequest) {
  const session = await authenticateRequest(req, ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN']);
  if (!session.ok) return authFailureResponse(session);
  const user = db.users.find(entry => entry.user_id === session.auth.userId)!;
  const platform = user.assigned_role === 'SYS_ADMIN' && user.user_id === 'u-admin' && !user.tenant_id;
  if (!platform && !user.tenant_id) return jsonError(403, 'BILLING_ACCESS', 'Your account is not assigned to a billing business.');
  return { user, platform };
}

const validAmount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 100_000_000;
const text = (value: unknown, limit = 240) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const failure = (message: string) => jsonError(422, 'BILLING_INPUT', message);

async function getBilling(req: NextRequest) {
  const access = await billingAccess(req);
  if (access instanceof Response) return access;
  const ledger = db.billing ?? createBillingLedger();
  const now = new Date().toISOString();
  const visible = (id: string) => access.platform || id === access.user.tenant_id;
  const invoices = ledger.invoices.filter(i => visible(i.tenantId));
  const invoice = invoices.find(i => i.id === req.nextUrl.searchParams.get('invoice'));
  if (req.nextUrl.searchParams.get('export') === 'invoices') {
    const cell = (value: string | number) => {
      const raw = String(value);
      const safe = /^[=+@\-\s]/.test(raw) ? "'" + raw : raw;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const rows = invoices.map(item => [item.id, item.businessName, item.period, item.lineItems.length,
      item.totalNgwee, invoiceBalance(ledger, item), item.issuedAt, effectiveDueAt(ledger, item), invoiceStatus(ledger, item, now)]);
    return new Response([
      ['Invoice', 'Business', 'Period', 'Transactions', 'Total (ngwee)', 'Balance (ngwee)', 'Issued', 'Deadline', 'Status'],
      ...rows,
    ].map(row => row.map(cell).join(',')).join('\r\n'), { headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="platinum-billing.csv"',
      'Cache-Control': 'no-store',
    } });
  }
  const proofId = req.nextUrl.searchParams.get('proof');
  if (proofId) {
    const proof = allPayments(ledger).find(p => p.id === proofId && visible(p.tenantId))?.proof;
    if (!proof) return jsonError(404, 'NOT_FOUND', 'Proof unavailable');
    return new Response(new Uint8Array(Buffer.from(proof.base64, 'base64')), { headers: {
      'Content-Type': proof.mediaType, 'Content-Disposition': 'attachment; filename="payment-proof"',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    } });
  }
  if (req.nextUrl.searchParams.has('invoice')) {
    if (!invoice) return jsonError(404, 'NOT_FOUND', 'Invoice unavailable');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const draw = (lines: string[]) => {
      const page = doc.addPage([595, 842]);
      lines.forEach((line, i) => page.drawText(line.replace(/[^\x20-\x7e]/g, '?').slice(0, 100), { x: 38, y: 795 - i * 17, size: 11, font }));
    };
    const header = ['PLATINUM COURIER | USAGE INVOICE', invoice.id, invoice.businessName, 'Period: ' + invoice.period, 'Issued: ' + invoice.issuedAt,
      'Due: ' + effectiveDueAt(ledger, invoice), 'Transactions: ' + invoice.lineItems.length,
      'Fee per transaction: ' + ([...new Set(invoice.lineItems.map(item => item.feeNgwee))].map(fee => 'ZMW ' + (fee / 100).toFixed(2)).join(', ') || 'No usage'), 'Total: ZMW ' + (invoice.totalNgwee / 100).toFixed(2),
      'Status: ' + invoiceStatus(ledger, invoice, now), 'Outstanding: ZMW ' + (invoiceBalance(ledger, invoice) / 100).toFixed(2), ''];
    const lines = invoice.lineItems.map(item => item.trackingReference + '   ' + item.completedAt + '   ZMW ' + (item.feeNgwee / 100).toFixed(2));
    draw([...header, ...lines.slice(0, 32)]);
    for (let index = 32; index < lines.length; index += 40) draw([invoice.id + ' | continued', ...lines.slice(index, index + 40)]);
    return new Response(new Uint8Array(await doc.save()), { headers: {
      'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="platinum-invoice.pdf"', 'Cache-Control': 'no-store',
    } });
  }
  const tenants = (ledger.tenants ?? []).filter(t => visible(t.id));
  const charges = ledger.charges.filter(c => visible(c.tenantId) && c.period === lusakaPeriod(now) &&
    !ledger.reversals?.some(r => r.chargeId === c.id));
  const response = jsonSuccess({
    platform: access.platform, tenants: tenants.map(t => ({ ...t, suspended: billingSuspended(ledger, t.id, now) })), charges,
    branches: access.platform ? db.branches.filter(b => b.is_active).map(b => ({ id: b.branch_id, name: b.branch_name })) : undefined,
    enforcement: access.platform ? ledger.enforcement : undefined,
    reminders: (ledger.reminders ?? []).filter(r => visible(r.tenantId) &&
      invoices.some(i => i.id === r.invoiceId && invoiceStatus(ledger, i, now) === 'OUTSTANDING')),
    credits: ledger.credits.filter(c => invoices.some(i => i.id === c.invoiceId)),
    refunds: (ledger.refunds ?? []).filter(r => invoices.some(i => i.id === r.invoiceId)),
    invoices: invoices.map(i => ({ ...i, balanceNgwee: invoiceBalance(ledger, i), refundDueNgwee: invoiceRefundDue(ledger, i), effectiveDueAt: effectiveDueAt(ledger, i),
      daysRemaining: Math.max(0, Math.ceil((Date.parse(effectiveDueAt(ledger, i)) - Date.parse(now)) / 86400000)),
      dispute: ledger.disputes?.findLast(d => d.invoiceId === i.id), status: invoiceStatus(ledger, i, now) })),
    payments: ledger.payments.filter(p => visible(p.tenantId)).map(({ proof, ...payment }) => ({ ...payment, hasProof: !!proof })),
    partialPayments: (ledger.partialPayments ?? []).filter(p => visible(p.tenantId)).map(({ proof, ...payment }) => ({ ...payment, hasProof: !!proof })),
    destination: ledger.lencoConfig ? undefined : ledger.destination,
    lencoConfig: access.platform ? ledger.lencoConfig : ledger.lencoConfig?.isActive ? {
      recipient: ledger.lencoConfig.recipient, mobile: ledger.lencoConfig.mobile, instructions: ledger.lencoConfig.instructions,
      referenceInstructions: ledger.lencoConfig.referenceInstructions, isActive: true,
    } : undefined,
    feeNgwee: ledger.feeNgwee, paymentWindowDays: ledger.paymentWindowDays,
    drafts: access.platform ? ledger.drafts ?? [] : undefined,
    audit: access.platform ? ledger.audit ?? [] : undefined,
    disputes: access.platform ? ledger.disputes ?? [] : undefined,
    staff: access.platform ? db.users.filter(u => u.user_id !== access.user.user_id)
      .map(u => ({ id: u.user_id, name: u.full_name, tenantId: u.tenant_id })) : undefined,
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

function parseProof(input: unknown): NonNullable<BillingLedger['payments'][number]['proof']> | undefined {
  if (!input) return undefined;
  const match = typeof input === 'string' && input.length <= 1_400_000 &&
    /^data:(application\/pdf|image\/png|image\/jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
  if (!match) throw new Error('Use a PDF, PNG or JPEG proof up to 1 MB.');
  const [, mediaType, base64] = match;
  const bytes = Buffer.from(base64, 'base64');
  const signature = mediaType === 'application/pdf' ? '255044462d' : mediaType === 'image/png' ? '89504e470d0a1a0a' : 'ffd8ff';
  if (!bytes.toString('hex', 0, signature.length / 2).startsWith(signature) || bytes.length > 1_048_576) throw new Error('Invalid proof file.');
  return { mediaType, base64 };
}

async function mutateBilling(req: NextRequest) {
  const access = await billingAccess(req);
  if (access instanceof Response) return access;
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const action = text(body.action);
  if (!access.platform && action !== 'submit' && action !== 'dispute' && action !== 'partial_submit' && action !== 'dispute_open') return jsonError(403, 'FORBIDDEN', 'Platform administrator required.');
  const ledger = db.billing ??= createBillingLedger();
  const now = new Date().toISOString();
  const actor = access.user.user_id;
  const reason = text(body.reason);
  const invoice = ledger.invoices.find(i => i.id === body.invoiceId && (access.platform || access.user.tenant_id === i.tenantId));
  let target = invoice?.id ?? '';
  try {
    switch (action) {
      case 'tenant': {
        const name = text(body.name, 100);
        if (!name) return failure('Business name is required.');
        target = randomUUID();
        (ledger.tenants ??= []).push({ id: target, name, createdAt: now });
        break;
      }
      case 'assign': {
        const tenant = ledger.tenants?.find(t => t.id === body.tenantId);
        const user = db.users.find(u => u.user_id === body.userId && u.user_id !== actor);
        if (!tenant || !user || user.tenant_id) return failure('Select an unassigned staff account and a business.');
        user.tenant_id = tenant.id;
        target = user.user_id;
        break;
      }
      case 'staff': {
        const tenant = ledger.tenants?.find(t => t.id === body.tenantId);
        const branch = db.branches.find(b => b.branch_id === body.branchId && b.is_active);
        const username = text(body.username, 80).toLowerCase();
        const name = text(body.name, 100);
        const password = body.password;
        const role = body.role;
        if (!tenant || !branch || !name || !/^[a-z0-9][a-z0-9_.-]{2,79}$/.test(username) ||
          typeof password !== 'string' || password.length < 12 || password.length > 128 ||
          (role !== 'BRANCH_MGR' && role !== 'COUNTER_CLERK' && role !== 'COLLECTION_CLERK' &&
            role !== 'DISPATCH_CLERK' && role !== 'RECEIVING_CLERK') ||
          db.users.some(u => u.username.toLowerCase() === username)) {
          return failure('Use an active branch, an unused username, and a password of at least 12 characters.');
        }
        target = randomUUID();
        db.users.push({ user_id: target, tenant_id: tenant.id, employee_number: 'STAFF-' + target.slice(0, 8),
          username, full_name: name, password_hash: hashPassword(password), mobile_phone: '',
          home_branch_id: branch.branch_id, assigned_role: role, account_status: 'ACTIVE',
          failed_login_attempts: 0, created_at: now });
        break;
      }
      case 'configure': {
        if (!validAmount(body.feeNgwee) || typeof body.days !== 'number' || !Number.isInteger(body.days) || body.days < 1 || body.days > 90) {
          return failure('Set a fee in ngwee and a payment window from 1 to 90 days.');
        }
        ledger.feeNgwee = body.feeNgwee;
        ledger.paymentWindowDays = body.days;
        ledger.destination = { recipient: text(body.recipient), mobile: text(body.mobile), instructions: text(body.instructions, 1000),
          referenceInstructions: text(body.referenceInstructions) };
        break;
      }
      case 'draft':
      case 'issue': {
        const tenant = ledger.tenants?.find(t => t.id === body.tenantId);
        if (!tenant) return failure('Select a business.');
        target = (action === 'draft' ? generateDraft : issueInvoice)(ledger, tenant, text(body.period), now).id;
        break;
      }
      case 'submit':
      case 'reconcile': {
        if (action === 'reconcile' && !reason) return failure('Document the verification source.');
        if (action === 'submit' && access.platform) return failure('Use manual reconciliation for verified receipts.');
        const reference = text(body.reference, 100).toUpperCase();
        const paidOn = text(body.paidOn);
        const amount = body.amountNgwee;
        if (!invoice || !validAmount(amount) || amount > invoiceBalance(ledger, invoice) || !reference ||
          !/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !Number.isFinite(Date.parse(paidOn)) ||
          new Date(paidOn).toISOString().slice(0, 10) !== paidOn || paidOn > now.slice(0, 10)) return failure('Enter a valid payment date, reference and outstanding amount.');
        if (allPayments(ledger).some(p => p.reference === reference && p.status !== 'REJECTED')) return failure('That payment reference has already been submitted.');
        const proof = parseProof(body.proof);
        target = randomUUID();
        ledger.payments.push({ id: target, invoiceId: invoice.id, tenantId: invoice.tenantId, reference,
          paidOn, submittedAt: now, submittedBy: actor, amountNgwee: amount, status: 'PENDING', proof });
        if (action === 'reconcile') reviewPayment(ledger, target, 'APPROVED', actor, now, reason);
        break;
      }
      case 'review': {
        if (body.decision !== 'APPROVED' && body.decision !== 'REJECTED') return failure('Choose a review decision.');
        const payment = reviewPayment(ledger, text(body.paymentId), body.decision, actor, now, reason);
        reconcileBillingAccount(ledger, payment.tenantId, now);
        target = payment.id;
        break;
      }
      case 'hold': {
        const tenant = ledger.tenants?.find(t => t.id === body.tenantId);
        if (!tenant || !reason || (body.state !== 'ACTIVE' && body.state !== 'SUSPENDED')) {
          return failure('Select a business, an account action and a reason.');
        }
        const suspended = body.state === 'SUSPENDED';
        if (!suspended && ledger.invoices.some(i => i.tenantId === tenant.id && invoiceStatus(ledger, i, now) === 'OVERDUE')) {
          return failure('Settle the overdue invoices or extend their deadlines before reactivating.');
        }
        (ledger.holds ??= []).push({ tenantId: tenant.id, suspended, at: now, actor, reason });
        reconcileBillingAccount(ledger, tenant.id, now);
        target = tenant.id;
        break;
      }
      case 'reverse': {
        const charge = ledger.charges.find(c => c.id === body.chargeId);
        if (!charge || !reason || ledger.reversals?.some(r => r.chargeId === charge.id)) {
          return failure('Select a charge that has not been reversed and enter a reason.');
        }
        const issued = ledger.invoices.find(i => i.lineItems.some(item => item.id === charge.id));
        if (issued) {
          if (charge.feeNgwee > invoiceCreditCapacity(ledger, issued)) {
            return failure('The remaining invoice amount available for credits is below this charge.');
          }
          ledger.credits.push({ id: randomUUID(), invoiceId: issued.id, amountNgwee: charge.feeNgwee, reason, actorId: actor, createdAt: now });
        }
        (ledger.reversals ??= []).push({ chargeId: charge.id, reason, at: now, actor });
        reconcileBillingAccount(ledger, charge.tenantId, now);
        target = charge.id;
        break;
      }
      case 'credit': {
        const amount = body.amountNgwee;
        if (!invoice || !reason || !validAmount(amount) || amount > invoiceCreditCapacity(ledger, invoice)) return failure('Enter a credit up to the remaining invoice amount available for credits and a reason.');
        ledger.credits.push({ id: randomUUID(), invoiceId: invoice.id, amountNgwee: amount, reason, actorId: actor, createdAt: now });
        break;
      }
      case 'refund': {
        const amount = body.amountNgwee;
        const reference = text(body.reference, 100).toUpperCase();
        if (!invoice || !reason || !reference || !validAmount(amount) || amount > invoiceRefundDue(ledger, invoice)) {
          return failure('Enter the verified refund amount, its reference and verification source.');
        }
        if (ledger.refunds?.some(refund => refund.reason.startsWith(reference + ': '))) return failure('This refund has already been recorded.');
        (ledger.refunds ??= []).push({ id: randomUUID(), invoiceId: invoice.id, amountNgwee: amount,
          reason: reference + ': ' + reason, actorId: actor, createdAt: now });
        break;
      }
      case 'extend': {
        const date = Date.parse(text(body.until));
        if (!invoice || !reason || !Number.isFinite(date) || date <= Date.parse(now) || date <= Date.parse(effectiveDueAt(ledger, invoice))) return failure('Enter a future deadline and a reason.');
        ledger.extensions.push({ invoiceId: invoice.id, until: new Date(date).toISOString(), reason, actorId: actor, createdAt: now });
        break;
      }
      case 'dispute':
        if (!invoice || !reason || invoiceBalance(ledger, invoice) === 0 || ledger.disputes?.some(d => d.invoiceId === invoice.id && !d.resolvedAt)) return failure('Select an outstanding invoice without an open dispute and enter a reason.');
        target = openDispute(ledger, { invoiceId: invoice.id, tenantId: invoice.tenantId, reason }, now, actor).id;
        break;
      case 'resolve': {
        const dispute = ledger.disputes?.find(d => d.invoiceId === invoice?.id && !d.resolvedAt);
        if (!dispute || !reason) return failure('Select a disputed invoice and enter a resolution.');
        dispute.resolvedAt = now;
        dispute.status = 'RESOLVED';
        dispute.resolvedBy = actor;
        dispute.resolution = reason;
        break;
      }
      case 'partial_submit': {
        if (access.platform) return failure('Use manual reconciliation for verified receipts.');
        const reference = text(body.reference, 100).toUpperCase();
        const paidOn = text(body.paidOn);
        const amount = body.amountNgwee;
        if (!invoice || !validAmount(amount) || amount > invoiceBalance(ledger, invoice) || !reference ||
          !/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !Number.isFinite(Date.parse(paidOn)) ||
          new Date(paidOn).toISOString().slice(0, 10) !== paidOn || paidOn > now.slice(0, 10)) return failure('Enter a valid payment date, reference and outstanding amount.');
        if (allPayments(ledger).some(p => p.reference === reference && p.status !== 'REJECTED')) return failure('That payment reference has already been submitted.');
        const proof = parseProof(body.proof);
        target = submitPartialPayment(ledger, { invoiceId: invoice.id, tenantId: invoice.tenantId, reference, paidOn, amountNgwee: amount, proof }, now, actor).id;
        break;
      }
      case 'partial_review': {
        if (body.decision !== 'APPROVED' && body.decision !== 'REJECTED') return failure('Choose a review decision.');
        const partialPayment = reviewPartialPayment(ledger, text(body.paymentId), body.decision, actor, now, reason);
        target = partialPayment.id;
        break;
      }
      case 'lenco_configure': {
        if (!validAmount(body.feeNgwee) || typeof body.days !== 'number' || !Number.isInteger(body.days) || body.days < 1 || body.days > 90) {
          return failure('Set a fee in ngwee and a payment window from 1 to 90 days.');
        }
        ledger.feeNgwee = body.feeNgwee;
        ledger.paymentWindowDays = body.days;
        setLencoConfig(ledger, {
          recipient: text(body.recipient),
          mobile: text(body.mobile),
          instructions: text(body.instructions, 1000),
          referenceInstructions: text(body.referenceInstructions),
          accountName: text(body.accountName),
          accountNumber: text(body.accountNumber),
          isActive: body.isActive === 'true' || body.isActive === true,
        }, actor, now);
        break;
      }
      case 'void_invoice': {
        if (!invoice || !reason) return failure('Select an invoice and enter a void reason.');
        if (invoiceBalance(ledger, invoice) > 0) return failure('Cannot void invoice with outstanding balance. Settle or credit first.');
        target = voidInvoice(ledger, invoice.id, actor, now, reason).id;
        break;
      }
      case 'tenant_toggle': {
        const tenant = ledger.tenants?.find(t => t.id === body.tenantId);
        if (!tenant) return failure('Select a business.');
        const isActive = body.state === 'ACTIVE';
        target = setTenantActive(ledger, tenant.id, isActive, actor, now).id;
        break;
      }
      case 'dispute_open': {
        if (!invoice || !reason || invoiceBalance(ledger, invoice) === 0 || ledger.disputes?.some(d => d.invoiceId === invoice.id && d.status === 'OPEN')) return failure('Select an outstanding invoice without an open dispute and enter a reason.');
        target = openDispute(ledger, { invoiceId: invoice.id, tenantId: invoice.tenantId, reason }, now, actor).id;
        break;
      }
      case 'dispute_resolve': {
        const dispute = ledger.disputes?.find(d => d.invoiceId === invoice?.id && d.status === 'OPEN');
        if (!dispute || !reason) return failure('Select a disputed invoice and enter a resolution.');
        target = resolveDispute(ledger, dispute.id, reason, actor, now).id;
        break;
      }
      default: return failure('Unknown billing action.');
    }
  } catch (error) {
    return failure(error instanceof Error ? error.message : 'Billing action failed.');
  }
  if (invoice) reconcileBillingAccount(ledger, invoice.tenantId, now);
  (ledger.audit ??= []).push({ action, actor, at: now, target, ...(reason ? { reason } : {}) });
  return jsonSuccess({ id: target });
}

export const GET = databaseRoute(getBilling);
export const POST = databaseRoute(mutateBilling, true);
