import { databaseRoute } from '@/lib/server/db';
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { findReceipt } from '@/lib/server/receipt';

async function handleGET(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const receipt = findReceipt(key);
  if (!receipt) return new Response(null, { status: 404 });
  const { payment, parcel, route } = receipt;
  const link = new URL('/receipt/' + key, process.env.RECEIPT_PUBLIC_ORIGIN || req.url).href;
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 525]);
  const ink = rgb(11/255,26/255,92/255);
  const title = await doc.embedFont(StandardFonts.TimesRoman);
  page.drawRectangle({x:0,y:425,width:420,height:100,color:ink});
  page.drawText('PLATINUM COURIER', {x:28,y:490,size:11,color:rgb(212/255,245/255,60/255)});
  page.drawText('Payment receipt', {x:28,y:446,size:31,font:title,color:rgb(1,1,1)});
  page.drawText('ZMW ' + payment.total_amount_zmw.toFixed(2), {x:28,y:377,size:28,color:ink});
  const rows = [
    ['Status',payment.payment_status.replaceAll('_',' ')],['Receipt',payment.receipt_number],
    ['Tracking',parcel.tracking_reference],['Route',route],['Payment method',payment.payment_method.replaceAll('_',' ')],
    ['Issued (UTC)',payment.payment_timestamp.slice(0,19).replace('T',' ')],
  ];
  rows.forEach(([label,value],i) => {
    const y = 337 - 30*i;
    page.drawText(label,{x:28,y,size:10,color:ink});
    page.drawText(value,{x:145,y,size:11,color:ink});
  });
  const qr = await doc.embedPng(await QRCode.toBuffer(link));
  page.drawImage(qr,{x:24,y:36,width:100,height:100});
  page.drawText('Verify receipt online',{x:135,y:97,size:14,color:ink});
  page.drawText('Scan or tap to check payment status.',{x:135,y:73,size:10,color:ink});
  const annotation = doc.context.register(doc.context.obj({ Type:'Annot',Subtype:'Link',Rect:[24,36,385,136],
    Border:[0,0,0],A:{Type:'Action',S:'URI',URI: PDFString.of(link)} }));
  page.node.set(PDFName.of('Annots'),doc.context.obj([annotation]));
  return new Response(new Uint8Array(await doc.save()), {headers:{'Content-Type':'application/pdf',
    'Content-Disposition':'inline; filename="' + payment.receipt_number + '.pdf"', 'Cache-Control':'private, no-store'}});
}

export const GET = databaseRoute(handleGET);
