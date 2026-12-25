/**
 * Real client-side PDF invoice with no new dependencies: builds a minimal
 * single-page PDF (Helvetica text) by hand and downloads it as a Blob.
 */
export interface InvoiceData {
  invoiceNo: string; orderCode: string; restaurantName: string; placedAt: string;
  billedTo: string; address: string;
  items: { name: string; quantity: number; unitPrice: number; lineTotal: number }[];
  itemSubtotal: number; couponCode: string; couponDiscount: number; deliveryFee: number;
  gst: number; platformFee: number; tip: number; total: number;
  paymentMethod: string; paymentStatus: string; paymentRef: string;
}

function esc(s: string): string {
  return s.replace(/[^\x20-\x7E]/g, '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function downloadInvoicePdf(inv: InvoiceData) {
  const lines: { text: string; size: number; bold?: boolean; gap?: number }[] = [
    { text: 'Suvai', size: 26, bold: true },
    { text: `Tax Invoice ${inv.invoiceNo}`, size: 13, bold: true, gap: 22 },
    { text: `Order ${inv.orderCode}  ·  ${new Date(inv.placedAt).toLocaleString()}`, size: 10 },
    { text: `Restaurant: ${inv.restaurantName}`, size: 10 },
    { text: `Billed to: ${inv.billedTo}`, size: 10 },
    { text: `Delivery address: ${inv.address}`, size: 10, gap: 24 },
    { text: 'Items', size: 12, bold: true },
    ...inv.items.map((i) => ({
      text: `${i.quantity} x ${i.name}    Rs.${i.lineTotal}`, size: 10,
    })),
    { text: '----------------------------------------', size: 10, gap: 20 },
    { text: `Item subtotal: Rs.${inv.itemSubtotal}`, size: 10 },
    ...(inv.couponDiscount > 0
      ? [{ text: `Coupon ${inv.couponCode} discount: - Rs.${inv.couponDiscount}`, size: 10 }]
      : []),
    { text: `Delivery fee: ${inv.deliveryFee === 0 ? 'FREE' : `Rs.${inv.deliveryFee}`}`, size: 10 },
    { text: `GST (5%): Rs.${inv.gst}`, size: 10 },
    { text: `Platform fee: Rs.${inv.platformFee}`, size: 10 },
    ...(inv.tip > 0 ? [{ text: `Delivery partner tip: Rs.${inv.tip}`, size: 10 }] : []),
    { text: `Total paid: Rs.${inv.total}`, size: 13, bold: true, gap: 22 },
    { text: `Payment: ${inv.paymentMethod} (${inv.paymentStatus})${inv.paymentRef ? `  Ref: ${inv.paymentRef}` : ''}`, size: 10 },
    { text: 'Thank you for ordering with Suvai!', size: 10, gap: 26 },
  ];
  let y = 800;
  const content = lines.map((l) => {
    y -= l.gap ?? 16;
    return `BT /${l.bold ? 'F2' : 'F1'} ${l.size} Tf 48 ${y} Td (${esc(l.text)}) Tj ET`;
  }).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((o) => { pdf += `${String(o).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${inv.invoiceNo}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
