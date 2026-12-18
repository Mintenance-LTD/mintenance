'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  CalendarDays,
  Users,
  FolderOpen,
  ArrowRight,
  Wrench,
  Award,
  FileText,
} from 'lucide-react';
import { usePropertyView } from '@/hooks/usePropertyView';
import { showPropertyTool } from '@mintenance/shared';
import { FeatureGateCard } from '@/components/FeatureGateCard';
import { TenantReportingCard } from './TenantReportingCard';
import RecurringMaintenance from './RecurringMaintenance';
import TenantContacts from './TenantContacts';
import TeamAccess from './TeamAccess';
import BulkOperations from './BulkOperations';
import RoomPhotoGallery from './RoomPhotoGallery';
import TenancyInspections from './TenancyInspections';
import { PropertyWorkQueue } from './PropertyWorkQueue';
import type { PropertyCertificateRecord } from './MintEditorialPropertyDocuments';
interface ManageJob {
  archived?: boolean;
  id: string;
  title: string;
  status: string;
  contractor?: string | null;
  amount: number;
  date: string;
  category: string;
}
interface Props {
  propertyId: string;
  propertyName: string;
  jobs: ManageJob[];
  certificates?: PropertyCertificateRecord[];
  onOpenMaintenance?: () => void;
  onOpenDocuments?: () => void;
}
export function MintEditorialPropertyManage({
  propertyId,
  propertyName,
  jobs,
  certificates = [],
  onOpenMaintenance,
  onOpenDocuments,
}: Props) {
  const { view } = usePropertyView();
  const search = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const requestedSection = search.get('manage');
  const section = ['work', 'people', 'records'].includes(requestedSection ?? '')
    ? requestedSection!
    : 'work';
  function setSection(value: string) {
    const next = new URLSearchParams(search.toString());
    next.set('tab', 'manage');
    next.set('manage', value);
    router.replace(pathname + '?' + next.toString(), { scroll: false });
  }
  const showPeopleSection = view !== 'home' || section === 'people';
  const visibleSection = section;
  const sections = [
    {
      id: 'work',
      title: 'Maintenance',
      detail: 'Schedules and open jobs',
      icon: CalendarDays,
    },
    {
      id: 'people',
      title: 'People and access',
      detail: 'Tenants, reporting and your team',
      icon: Users,
    },
    {
      id: 'records',
      title: 'Property records',
      detail: 'Inspections, room photos and files',
      icon: FolderOpen,
    },
  ];
  return (
    <div className='pw-stack'>
      <nav aria-label='Property management sections' className='pw-sections'>
        {sections
          .filter((item) => showPeopleSection || item.id !== 'people')
          .map(({ id, title, detail, icon: Icon }) => (
            <button
              key={id}
              type='button'
              className='pw-section'
              aria-pressed={visibleSection === id}
              aria-controls={'manage-' + id}
              onClick={() => setSection(id)}
            >
              <span className='pw-icon' aria-hidden='true'>
                <Icon size={24} strokeWidth={1.8} />
              </span>
              <div className='pw-section-copy'>
                <strong>{title}</strong>
                <span>{detail}</span>
              </div>
            </button>
          ))}
      </nav>
      <section
        hidden={visibleSection !== 'work'}
        id='manage-work'
        aria-labelledby='manage-work-title'
        className='pw-stack'
      >
        <div className='pw-between'>
          <div>
            <h2 id='manage-work-title'>Plan and coordinate work</h2>
            <p className='pw-muted' style={{ marginTop: 5 }}>
              Review due maintenance and arrange work at one or more properties.
            </p>
          </div>
          {onOpenMaintenance && (
            <button className='pw-btn' onClick={onOpenMaintenance}>
              Open maintenance plan <ArrowRight size={17} />
            </button>
          )}
        </div>
        <div className='pw-split'>
          <div className='pw-legacy'>
            <FeatureGateCard featureId='HOMEOWNER_RECURRING_MAINTENANCE'>
              <RecurringMaintenance propertyId={propertyId} />
            </FeatureGateCard>
          </div>
          {showPropertyTool(view, 'team') ? (
            <div className='pw-legacy'>
              <FeatureGateCard featureId='HOMEOWNER_BULK_OPERATIONS'>
                <BulkOperations
                  propertyId={propertyId}
                  jobs={jobs.filter((job) => !job.archived)}
                />
              </FeatureGateCard>
            </div>
          ) : (
            <section className='pw-card'>
              <h3>Arrange work</h3>
              <Link
                className='pw-btn pw-btn-primary'
                href={'/jobs/create?property_id=' + propertyId}
              >
                Post a job for this property <ArrowRight size={18} />
              </Link>
            </section>
          )}
        </div>
        <PropertyWorkQueue jobs={jobs} />
      </section>
      <section
        hidden={visibleSection !== 'people'}
        id='manage-people'
        aria-labelledby='manage-people-title'
        className='pw-stack'
      >
        <h2 id='manage-people-title'>People and access</h2>
        <div className='pw-split'>
          <div className='pw-stack'>
            {showPropertyTool(view, 'rental') && (
              <div className='pw-legacy'>
                <FeatureGateCard featureId='HOMEOWNER_TENANT_CONTACTS'>
                  <TenantContacts propertyId={propertyId} />
                </FeatureGateCard>
              </div>
            )}
            {(showPropertyTool(view, 'team') || section === 'people') && (
              <div className='pw-legacy'>
                <FeatureGateCard featureId='HOMEOWNER_TEAM_ACCESS'>
                  <TeamAccess propertyId={propertyId} />
                </FeatureGateCard>
              </div>
            )}
          </div>
          <div className='pw-stack'>
            {showPropertyTool(view, 'rental') && (
              <div className='pw-legacy'>
                <FeatureGateCard featureId='HOMEOWNER_TENANT_REPORTING'>
                  <TenantReportingCard
                    propertyId={propertyId}
                    propertyName={propertyName}
                    showActionQueueLink={false}
                  />
                </FeatureGateCard>
              </div>
            )}
            <section className='pw-card'>
              <div className='pw-row'>
                <span className='pw-icon'>
                  <Wrench size={26} />
                </span>
                <div>
                  <h3>Tenant reports</h3>
                  <p className='pw-muted'>
                    Review reported issues and team follow-ups for this
                    property.
                  </p>
                </div>
              </div>
              <Link
                className='pw-btn'
                style={{ marginTop: 18 }}
                href={`/properties/work-queue?property=${encodeURIComponent(propertyId)}`}
              >
                Open property action queue <ArrowRight size={16} />
              </Link>
            </section>
          </div>
        </div>
      </section>
      <section
        hidden={visibleSection !== 'records'}
        id='manage-records'
        aria-labelledby='manage-records-title'
        className='pw-stack'
      >
        <h2 id='manage-records-title' className='sr-only'>
          Property records
        </h2>
        <div className='pw-split'>
          <div className='pw-stack'>
            {visibleSection === 'records' && (
              <div className='pw-legacy'>
                <TenancyInspections key={propertyId} propertyId={propertyId} />
              </div>
            )}
            <div className='pw-legacy'>
              <FeatureGateCard featureId='HOMEOWNER_ROOM_PHOTOS'>
                <RoomPhotoGallery propertyId={propertyId} />
              </FeatureGateCard>
            </div>
          </div>
          <aside className='pw-stack'>
            {showPropertyTool(view, 'rental') && (
              <FeatureGateCard featureId='HOMEOWNER_PORTFOLIO_ANALYTICS'>
                <section className='pw-card'>
                  <div className='pw-record-title'>
                    <span className='pw-icon'>
                      <Award size={20} />
                    </span>
                    <h3>Compliance records</h3>
                  </div>
                  {certificates.length ? (
                    <>
                      <p className='pw-record-note'>
                        {certificates.length} certificate
                        {certificates.length === 1 ? '' : 's'} on file
                      </p>
                      <ul className='divide-y divide-slate-100'>
                        {[...certificates]
                          .sort((a, b) =>
                            (a.expiry_date || '9999').localeCompare(
                              b.expiry_date || '9999'
                            )
                          )
                          .slice(0, 3)
                          .map((cert) => (
                            <li className='py-3 text-sm' key={cert.id}>
                              <strong className='capitalize'>
                                {cert.cert_type.replace(/_/g, ' ')}
                              </strong>
                              <div className='pw-muted'>
                                {cert.expiry_date
                                  ? 'Expiry ' +
                                    new Date(
                                      cert.expiry_date
                                    ).toLocaleDateString('en-GB', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                      timeZone: 'UTC',
                                    })
                                  : 'No expiry date recorded'}
                              </div>
                            </li>
                          ))}
                      </ul>
                    </>
                  ) : (
                    <p className='pw-record-note'>
                      No certificates on file. Add your first certificate to
                      track expiry dates.
                    </p>
                  )}
                  <Link
                    className='pw-text-button pw-row'
                    href='/properties/compliance'
                  >
                    View compliance dashboard <ArrowRight size={17} />
                  </Link>
                </section>
              </FeatureGateCard>
            )}
            <section className='pw-card'>
              <div className='pw-record-title'>
                <span className='pw-icon'>
                  <FileText size={20} />
                </span>
                <h3>Related documents</h3>
              </div>
              <p className='pw-record-note'>
                Find leases, warranties and supporting property files.
              </p>
              {onOpenDocuments ? (
                <button
                  className='pw-text-button pw-row'
                  onClick={onOpenDocuments}
                >
                  Open documents <ArrowRight size={17} />
                </button>
              ) : (
                <Link
                  className='pw-btn'
                  href={'/properties/' + propertyId + '?tab=documents'}
                >
                  Open documents
                </Link>
              )}
            </section>
          </aside>
        </div>
      </section>
    </div>
  );
}
