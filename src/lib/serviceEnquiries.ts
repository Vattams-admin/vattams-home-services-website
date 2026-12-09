export const servicePhone = 'tel:+916374068296';
export const inspectionAmount = 400;
export const inspectionDistanceKm = 10;

export const acListedPrices = [
  { name: 'Installation (Indoor + Outdoor)', amount: 1500 },
  { name: 'Installation (Indoor Only)', amount: 800 },
  { name: 'Uninstallation', amount: 800 },
  { name: 'Deep Cleaning', amount: 1400 },
  { name: 'General Service', amount: 600 },
  { name: 'Gas Filling (Full)', amount: 3000 },
] as const;

export type Appliance = 'AC' | 'Washing machine' | 'Refrigerator';

export function serviceEnquiryLink(appliance: Appliance) {
  const message = appliance === 'AC'
    ? 'Hi VATTAMS, I would like to enquire about AC service. Please confirm availability and the total charge for my area.'
    : `Hi VATTAMS, I would like to request a ${appliance.toLowerCase()} inspection. Please tell me if my area is covered and how to arrange a repair quote after inspection.`;
  return 'https://wa.me/916374068296?text=' + encodeURIComponent(message);
}

export function quoteOnlyAppliance(label: string): Appliance | null {
  const value = label.trim().toLowerCase();
  if (value.includes('washing machine')) return 'Washing machine';
  if (value.includes('refrigerator') || value.includes('fridge')) return 'Refrigerator';
  return null;
}
