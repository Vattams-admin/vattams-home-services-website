import { Phone, Refrigerator, WashingMachine, Wind } from 'lucide-react';
import { formatINR } from '@/lib/pricing';
import { acListedPrices, inspectionAmount, inspectionDistanceKm, serviceEnquiryLink, servicePhone } from '@/lib/serviceEnquiries';

export function InspectionQuoteOptions() {
  return (
    <aside aria-label="Appliance repair inspections" className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
      <h3 className="text-lg font-bold text-navy-950">Repair inspection: {formatINR(inspectionAmount)} within {inspectionDistanceKm} km</h3>
      <p className="mt-2 text-sm leading-6 text-slate-700">
        For AC, washing machine and refrigerator. This is the inspection charge only. Washing machine and refrigerator repair is quoted after we diagnose the issue. Confirm coverage and any applicable charges before agreeing.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <a href={serviceEnquiryLink('Washing machine')} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-950 px-4 py-2 text-sm font-semibold text-white"><WashingMachine size={16} aria-hidden="true" /> Request washing machine inspection</a>
        <a href={serviceEnquiryLink('Refrigerator')} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-950 px-4 py-2 text-sm font-semibold text-white"><Refrigerator size={16} aria-hidden="true" /> Request refrigerator inspection</a>
        <a href={servicePhone} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-navy-950"><Phone size={16} aria-hidden="true" /> Call VATTAMS</a>
      </div>
    </aside>
  );
}

export default function CustomerServicePriceCards({ variant = 'home' }: { variant?: 'home' | 'page' }) {
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <article className={`rounded-2xl border border-gold-200 bg-white shadow-sm ${variant === 'page' ? 'p-6 sm:p-7' : 'p-5 sm:p-6'}`}>
        <div className="flex items-center gap-3">
          <Wind size={22} className="text-amber-700" aria-hidden="true" />
          <h3 className="text-xl font-bold text-navy-950">AC service price list</h3>
        </div>
        <dl className="mt-3 divide-y divide-slate-200">
          {acListedPrices.map(({ name, amount }) => (
            <div key={name} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
              <dt className="font-medium text-slate-700">{name}</dt>
              <dd className="shrink-0 font-bold tabular-nums text-navy-950">{formatINR(amount)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Contact us to confirm availability, the final total and any applicable charges before booking.
        </p>
        <a href={serviceEnquiryLink('AC')} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-navy-950 px-4 py-2 text-sm font-semibold text-white">Ask about AC service on WhatsApp</a>
      </article>
      <InspectionQuoteOptions />
    </div>
  );
}
