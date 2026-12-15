'use client';

import React, { useState } from 'react';
import { fetchWithCsrf } from '@/lib/csrf-client';
import { theme } from '@/lib/theme';
import { MapPin, List, Map } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { NotificationBanner } from '@/components/ui/NotificationBanner';
import { DataTable, Column } from '@/components/ui/DataTable';
import { ServiceAreasMap } from './ServiceAreasMap';
import { findOverlappingAreas, getOverlapWarningMessage } from '@/lib/maps';

interface ServiceArea {
  id: string;
  location: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
  radius_km: number;
  latitude?: number;
  longitude?: number;
  is_active: boolean;
  priority?: number;
}

export function ServiceAreasClient({
  serviceAreas: initial,
}: {
  serviceAreas: ServiceArea[];
}) {
  const [serviceAreas, setServiceAreas] = useState<ServiceArea[]>(initial);
  const [newLocation, setNewLocation] = useState('');
  const [newRadius, setNewRadius] = useState(25);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [notification, setNotification] = useState<{
    tone: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'map'>('table');
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const handleAddArea = async () => {
    if (!newLocation.trim()) {
      setNotification({
        tone: 'error',
        message: 'Please enter a location before adding a service area.',
      });
      return;
    }

    setIsAdding(true);
    try {
      const response = await fetchWithCsrf('/api/contractor/add-service-area', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: newLocation.trim(),
          serviceRadius: newRadius,
          country: 'UK',
        }),
      });

      if (!response.ok) {
        setNotification({
          tone: 'error',
          message:
            response.status === 409
              ? 'This service area already exists.'
              : response.status === 400
                ? 'Check the location or try a full UK postcode.'
                : 'Could not save this area. Try again.',
        });
        return;
      }
      const area = await response.json();
      setServiceAreas((current) => [
        ...current,
        { ...area, radius_km: area.serviceRadius, is_active: area.isActive },
      ]);
      setNewLocation('');
      setNewRadius(25);
      setNotification({
        tone: 'success',
        message: 'Service area added successfully.',
      });
    } catch {
      setNotification({
        tone: 'error',
        message: 'Failed to add service area.',
      });
    } finally {
      setIsAdding(false);
    }
  };

  const handleToggleActive = async (areaId: string, currentStatus: boolean) => {
    setUpdatingId(areaId);
    try {
      const response = await fetchWithCsrf(
        '/api/contractor/toggle-service-area',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            serviceAreaId: areaId,
            isActive: !currentStatus,
          }),
        }
      );
      if (!response.ok) throw new Error('Update rejected');
      setServiceAreas((current) =>
        current.map((area) =>
          area.id === areaId ? { ...area, is_active: !currentStatus } : area
        )
      );
    } catch {
      setNotification({
        tone: 'error',
        message: 'Failed to update area status.',
      });
      return;
    } finally {
      setUpdatingId(null);
    }

    setNotification({
      tone: 'info',
      message: `Service area ${!currentStatus ? 'activated' : 'deactivated'}.`,
    });
  };

  const activeCount = serviceAreas.filter((area) => area.is_active).length;

  // Detect overlapping service areas
  const overlaps = findOverlappingAreas(
    serviceAreas
      .filter((area) => area.latitude != null && area.longitude != null)
      .map((area) => ({
        id: area.id,
        latitude: area.latitude!,
        longitude: area.longitude!,
        radius_km: area.radius_km,
        city: area.city,
        state: area.state,
        is_active: area.is_active,
      }))
  );

  const areaColumns: Column<ServiceArea>[] = [
    {
      key: 'location',
      label: 'Location',
      render: (area) => (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: theme.spacing[2],
          }}
        >
          <MapPin
            className='h-[18px] w-[18px]'
            style={{ color: theme.colors.primary }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontWeight: theme.typography.fontWeight.semibold }}>
              {area.location}
            </span>
            {area.zipCode && area.zipCode !== area.location && (
              <span
                style={{
                  fontSize: theme.typography.fontSize.xs,
                  color: theme.colors.textSecondary,
                }}
              >
                {area.zipCode}
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'radius_km',
      label: 'Radius',
      align: 'center' as const,
      render: (area) => (
        <span style={{ fontWeight: theme.typography.fontWeight.medium }}>
          {area.radius_km} km
        </span>
      ),
    },
    {
      key: 'coverage' as keyof ServiceArea,
      label: 'Zone size',
      align: 'center' as const,
      render: (area) => (
        <span
          style={{
            color: theme.colors.textSecondary,
            fontSize: theme.typography.fontSize.sm,
          }}
        >
          {(Math.PI * area.radius_km * area.radius_km).toFixed(0)} km²
        </span>
      ),
    },
    {
      key: 'priority',
      label: 'Priority',
      align: 'center' as const,
      render: (area) => (
        <span
          style={{
            padding: `${theme.spacing[1]} ${theme.spacing[3]}`,
            borderRadius: '12px',
            backgroundColor: theme.colors.backgroundSecondary,
            fontSize: theme.typography.fontSize.xs,
            fontWeight: theme.typography.fontWeight.semibold,
          }}
        >
          {area.priority || '-'}
        </span>
      ),
    },
    {
      key: 'is_active',
      label: 'Status',
      align: 'center' as const,
      render: (area) => (
        <span
          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${area.is_active ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-100 text-slate-800'}`}
        >
          {area.is_active ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    {
      key: 'actions' as keyof ServiceArea,
      label: 'Actions',
      align: 'right' as const,
      render: (area) => (
        <Button
          variant={area.is_active ? 'outline' : 'primary'}
          size='sm'
          aria-label={`${area.is_active ? 'Deactivate' : 'Activate'} ${area.location}`}
          disabled={updatingId !== null}
          onClick={() => handleToggleActive(area.id, area.is_active)}
        >
          {area.is_active ? 'Deactivate' : 'Activate'}
        </Button>
      ),
    },
  ];

  return (
    <div
      style={{
        padding: 'clamp(0px, 4vw - 14px, 24px)',
        display: 'flex',
        flexDirection: 'column',
        gap: theme.spacing[6],
      }}
    >
      {notification && (
        <NotificationBanner
          tone={
            notification.tone === 'info'
              ? 'info'
              : notification.tone === 'success'
                ? 'success'
                : 'error'
          }
          message={notification.message}
          onDismiss={() => setNotification(null)}
        />
      )}

      {/* Overlap Detection Warnings */}
      {overlaps.length > 0 &&
        overlaps
          .slice(0, 3)
          .map((overlap, index) => (
            <NotificationBanner
              key={`overlap-${index}`}
              tone='warning'
              message={getOverlapWarningMessage(overlap)}
            />
          ))}

      <header className='flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h1 className='t-h1'>Service coverage areas</h1>
          <p className='t-body'>
            Choose where you work and how far you travel from each location.
          </p>
        </div>
        <span className='inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900'>
          <MapPin size={16} aria-hidden='true' />
          {activeCount} of {serviceAreas.length} active
        </span>
      </header>

      <section
        style={{
          backgroundColor: theme.colors.surface,
          borderRadius: '20px',
          border: `1px solid ${theme.colors.border}`,
          padding: theme.spacing[6],
          display: 'flex',
          flexDirection: 'column',
          gap: theme.spacing[4],
        }}
      >
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <h2
              style={{
                fontSize: theme.typography.fontSize['2xl'],
                fontWeight: theme.typography.fontWeight.bold,
                margin: 0,
              }}
            >
              Add new area
            </h2>
            <p
              style={{
                margin: 0,
                fontSize: theme.typography.fontSize.xs,
                color: theme.colors.textSecondary,
              }}
            >
              Use a full UK postcode for a closer match, or enter a major city.
              The radius starts at the approximate centre.
            </p>
          </div>
        </header>
        <div
          style={{ display: 'flex', gap: theme.spacing[4], flexWrap: 'wrap' }}
        >
          <div style={{ flex: '1 1 250px', minWidth: 0 }}>
            <Input
              label='Location'
              disabled={isAdding}
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              placeholder='e.g. Bristol or BS1 5AH'
            />
          </div>
          <div style={{ flex: '1 1 110px', minWidth: 0 }}>
            <label
              htmlFor='area-radius'
              style={{
                display: 'block',
                fontSize: theme.typography.fontSize.sm,
                fontWeight: theme.typography.fontWeight.medium,
                marginBottom: theme.spacing[2],
              }}
            >
              Radius (km)
            </label>
            <select
              id='area-radius'
              disabled={isAdding}
              value={newRadius}
              onChange={(e) => setNewRadius(parseInt(e.target.value))}
              style={{
                width: '100%',
                padding: `${theme.spacing[2]} ${theme.spacing[3]}`,
                border: `1px solid ${theme.colors.border}`,
                borderRadius: theme.borderRadius.md,
                fontSize: theme.typography.fontSize.base,
              }}
            >
              {[5, 10, 20, 25, 50, 75].map((option) => (
                <option key={option} value={option}>
                  {option} km
                </option>
              ))}
            </select>
          </div>
          <div style={{ flex: '0 0 auto', alignSelf: 'flex-end' }}>
            <Button
              onClick={handleAddArea}
              disabled={isAdding}
              variant='primary'
            >
              {isAdding ? 'Adding...' : 'Add area'}
            </Button>
          </div>
        </div>
      </section>

      {/* View Toggle Buttons */}
      <div
        style={{
          display: 'flex',
          gap: theme.spacing[2],
          justifyContent: 'flex-start',
          flexWrap: 'wrap',
        }}
      >
        <Button
          aria-pressed={viewMode === 'table'}
          variant={viewMode === 'table' ? 'primary' : 'outline'}
          size='md'
          onClick={() => setViewMode('table')}
          leftIcon={<List className='h-[18px] w-[18px]' />}
        >
          List
        </Button>
        <Button
          aria-pressed={viewMode === 'map'}
          variant={viewMode === 'map' ? 'primary' : 'outline'}
          size='md'
          onClick={() => setViewMode('map')}
          leftIcon={<Map className='h-[18px] w-[18px]' />}
        >
          Map
        </Button>
      </div>
      {viewMode === 'map' ? (
        <ServiceAreasMap
          serviceAreas={serviceAreas
            .filter((area) => area.latitude != null && area.longitude != null)
            .map((area) => ({
              id: area.id,
              city: area.city || area.location,
              state: area.state || '',
              zipCode: area.zipCode || null,
              latitude: area.latitude!,
              longitude: area.longitude!,
              radius_km: area.radius_km,
              is_active: area.is_active,
              priority: area.priority,
            }))}
          onAreaClick={(area) => {
            setSelectedAreaId(area.id);
            setViewMode('table'); // Switch to table to show details
          }}
          selectedAreaId={selectedAreaId}
        />
      ) : (
        <DataTable
          data={serviceAreas}
          columns={areaColumns}
          title='Your Service Areas'
          emptyMessage='No service areas defined yet. Add your first area to start receiving job requests in your region.'
        />
      )}
    </div>
  );
}
