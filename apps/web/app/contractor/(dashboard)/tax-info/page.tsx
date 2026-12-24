import type { Metadata } from 'next';
import { TaxInfoForm } from './TaxInfoForm';

export const metadata: Metadata = {
  title: 'Tax Information | Mintenance',
  description:
    'Manage contractor tax details for earnings statements, identity checks and applicable reporting.',
};

export default function TaxInfoPage() {
  return <TaxInfoForm />;
}
