// Bundled fictional sample documents — embedded in JS so the demo works
// instantly, including from file://, with no fetch. All names, GSTINs and
// amounts are invented. Sample 3 has deliberate errors; sample 4 duplicates
// sample 1's invoice number; sample 6 is a delivery note with no tax/due date.

export const SAMPLE_DOCUMENTS = [
  {
    name: 'sample-1-clean-invoice.txt',
    text: `Aarav Office Supplies Pvt Ltd
TAX INVOICE
GSTIN: 27ABCDE1234F1Z5
Invoice No: INV-2026-1042
Invoice Date: 01 Dec 2026
Due Date: 31 Dec 2026
Bill To: Northwind Traders, Andheri West, Mumbai
Items:
Printer Paper A4 (Box of 5 Reams) | 10 | 350.00 | 3,500.00
Ink Cartridges (Black) | 4 | 1,250.00 | 5,000.00
Desk Organizer Set | 5 | 600.00 | 3,000.00
Subtotal: ₹11,500.00
CGST @ 9%: ₹1,035.00
SGST @ 9%: ₹1,035.00
Grand Total: ₹13,570.00
Payment terms: Net 30 days.`,
  },
  {
    name: 'sample-2-igst-invoice.txt',
    text: `Vendor: Kaveri Cloud Services LLP
TAX INVOICE
GSTIN: 29AAKCK5678L1Z3
Invoice Number: KCS/2026/089
Invoice Date: 05/12/2026
Due Date: 04/01/2027
Bill To: Northwind Traders, Mumbai (Maharashtra)
Managed Cloud Hosting (Monthly) 1 x ₹1,00,000.00 = ₹1,00,000.00
Migration Consulting (Hours) 20 x ₹2,500.00 = ₹50,000.00
Subtotal: ₹1,50,000.00
IGST @ 18%: ₹27,000.00
Total Amount Payable: ₹1,77,000.00`,
  },
  {
    name: 'sample-3-deliberate-errors.txt',
    text: `Nova Industrial Traders
TAX INVOICE
GSTIN: 27ABC1234F1Z5
Invoice No: NIT-7781
Invoice Date: 10 Dec 2026
Due Date: 05 Dec 2026
Bill To: Northwind Traders, Pune
Steel Fasteners (Box)    2    10,000.00    20,000.00
Safety Gloves (Pack)    3    5,000.00    15,000.00
Subtotal: ₹38,000.00
CGST @ 9%: ₹3,000.00
SGST @ 9%: ₹3,000.00
Grand Total: ₹47,000.00`,
  },
  {
    name: 'sample-4-duplicate-of-sample-1.txt',
    text: `Aarav Office Supplies Pvt Ltd
TAX INVOICE
GSTIN: 27ABCDE1234F1Z5
Invoice No: INV-2026-1042
Invoice Date: 01 Dec 2026
Due Date: 31 Dec 2026
Bill To: Northwind Traders, Andheri West, Mumbai
Items:
Printer Paper A4 (Box of 5 Reams) | 10 | 350.00 | 3,500.00
Ink Cartridges (Black) | 4 | 1,250.00 | 5,000.00
Desk Organizer Set | 5 | 600.00 | 3,000.00
Subtotal: ₹11,500.00
CGST @ 9%: ₹1,035.00
SGST @ 9%: ₹1,035.00
Grand Total: ₹13,570.00
Received again by email on 12 Dec 2026.`,
  },
  {
    name: 'sample-5-purchase-order.csv',
    text: `PURCHASE ORDER
Vendor: Meera Packaging Solutions
GSTIN: 24AAQCM4321P1Z8
PO Number: PO-2026-331
Order Date: 2026-12-08
Due Date: 2026-12-22
Ship To: Northwind Traders Warehouse, Ahmedabad
Corrugated Boxes (Large), 500, 42.00, 21000.00
Kraft Tape Rolls, 100, 85.00, 8500.00
Subtotal: ₹29,500.00
CGST @ 9%: ₹2,655.00
SGST @ 9%: ₹2,655.00
Grand Total: ₹34,810.00`,
  },
  {
    name: 'sample-6-delivery-note.txt',
    text: `DELIVERY NOTE
Vendor: Sahyadri Fresh Foods
GSTIN: 27AAJCS9876Q1Z4
Delivery Note No: DN-2026-552
Date: 12 Dec 2026
Delivered To: Northwind Traders Canteen, Mumbai
Fresh Vegetables Assorted | 40 | 120.00 | 4,800.00
Dairy Products Assorted | 25 | 200.00 | 5,000.00
Subtotal: ₹9,800.00
Grand Total: ₹9,800.00
Goods received in good condition.`,
  },
];
