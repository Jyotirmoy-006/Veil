export interface SampleDocument {
  readonly id: 'lab' | 'loan' | 'rental';
  readonly label: string;
  readonly text: string;
}

// All sample documents below use 100% FAKE, synthetic data.
export const SAMPLE_DOCUMENTS: readonly SampleDocument[] = [
  {
    id: 'lab',
    label: 'Sample: Lab Report',
    text: `METRO DIAGNOSTICS LAB REPORT
Report Date: 14/11/2026
Lab Ref: 1045998877
Patient Name: Aarav Mehta
DOB: 19/04/1988
Referred By: Dr. Kavita Rao
Contact: +91 98765 43210 | aarav.mehta@example.com
Address: Flat 402, Indiranagar, Bengaluru 560038

Complete Blood Count (CBC):
- Hemoglobin: 9.1 g/dL (Low; ref 13.0-17.0)
- WBC: 11,200 /uL (High; ref 4,000-11,000)
- Platelets: 2,40,000 /uL (Normal)
- Ferritin: 10 ng/mL (Low)`,
  },
  {
    id: 'loan',
    label: 'Sample: Loan Agreement',
    text: `PERSONAL LOAN SANCTION SUMMARY
Agreement Date: 01/10/2026
Borrower: Priya Nair
PAN: ABCDE1234F
Aadhaar: 9999 1111 2221
Email: priya.nair@example.org | Phone: 9123456789
Disbursement Account No: 12345678901234
IFSC: HDFC0001234
UPI Repayment ID: priyanair@okhdfcbank

Terms:
- Principal Amount: Rs. 4,50,000
- Monthly EMI: EMI 12500 for 48 months
- Floating Interest Rate: 11.75% p.a. (subject to quarterly reset)
- Prepayment Penalty: 4% on outstanding principal if closed within 12 months
- Late Fee: 2% per month on overdue EMI`,
  },
  {
    id: 'rental',
    label: 'Sample: Rental Agreement',
    text: `RESIDENTIAL LEASE AGREEMENT (SUMMARY)
Lease Start Date: 01/06/2026
Landlord: Mr. Suresh Iyer (suresh.iyer@mail.in, +91 98112 23344)
Tenant: Ms. Ananya Sen (ananya@ybl, 09876543210)
Premises Address: 24 MG Road, Sector 14, Pune, PIN Code 411001

Key Clauses:
- Monthly Rent: Rs. 32,000 due by the 5th of each month
- Security Deposit: Rs. 1,00,000 (refundable within 30 days of handover)
- Lock-in Period: 6 months; 2 months notice required thereafter
- Annual Escalation: 8% automatic increase after 11 months`,
  },
];
