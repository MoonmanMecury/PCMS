import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { authFailureResponse, jsonError, jsonSuccess } from '@/lib/server/http';
import { findReceipt } from '@/lib/server/receipt';
import { db, logAudit } from '@/lib/server/db';

async function handlePOST(req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const session = await authenticateRequest(req, ['COUNTER_CLERK','BRANCH_MGR','SYS_ADMIN']);
  if (!session.ok) return authFailureResponse(session);
  const { key } = await ctx.params;
  const receipt = findReceipt(key);
  const tenantId = db.users.find(user => user.user_id === session.auth.userId)?.tenant_id;
  if (!receipt || receipt.parcel.tenant_id !== tenantId || receipt.payment.branch_id !== session.activeBranchId) return jsonError(404,'NOT_FOUND','Receipt unavailable.');
  const { payment, parcel } = receipt;
  if (payment.payment_status !== 'PAID') return jsonError(409,'UNPAID','Payment is no longer settled.');
  if (payment.whatsapp_status === 'accepted') return jsonSuccess({accepted:true});
  if (payment.whatsapp_status === 'sending' || payment.whatsapp_status === 'unknown') {
    return jsonError(409,'PENDING','Check the existing WhatsApp delivery attempt before resending.');
  }
  const { RECEIPT_PUBLIC_ORIGIN: origin, WHATSAPP_ACCESS_TOKEN: token, WHATSAPP_PHONE_NUMBER_ID: phoneId,
    WHATSAPP_GRAPH_VERSION: version, WHATSAPP_RECEIPT_TEMPLATE: template } = process.env;
  if (!origin?.startsWith('https://') || !token || !phoneId || !version || !template) {
    return jsonError(503,'UNCONFIGURED','WhatsApp delivery is not configured. The PDF is available.');
  }
  payment.whatsapp_status = 'sending';
  try {
    const response = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
      method:'POST', signal:AbortSignal.timeout(15000), headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({ messaging_product:'whatsapp', to:parcel.sender_phone.replace(/[^0-9]/g,'').replace(/^0/,'260'),
        type:'template',template:{name:template, language:{code:process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US'},
          components:[{type:'header',parameters:[{type:'document',document:{
            link:new URL('/api/v1/receipts/'+key+'/pdf',origin).href,filename:payment.receipt_number+'.pdf',
          }}]}]}}),
    });
    const result = await response.json();
    payment.whatsapp_status = response.ok && result.messages?.[0]?.id ? 'accepted' : response.status >= 400 && response.status < 500 ? 'failed' : 'unknown';
  } catch { payment.whatsapp_status = 'unknown'; }
  logAudit({ acting_user_id:session.auth.userId, acting_role:session.auth.role,branch_id:payment.branch_id,
    event_name:'EVENT_WHATSAPP_RECEIPT_ATTEMPT', entity_type:'PAYMENT', entity_id:payment.payment_id,
    details_jsonb:{status:payment.whatsapp_status} });
  return payment.whatsapp_status === 'accepted' ? jsonSuccess({accepted:true})
    : jsonError(502,'SEND_FAILED',payment.whatsapp_status === 'unknown' ? 'WhatsApp acceptance could not be confirmed.' : 'WhatsApp declined the receipt.');
}

export const POST = databaseRoute(handlePOST, true);
