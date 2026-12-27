import { AssessmentStep } from '../types';

// ---------------------------------------------------------------------------
// Property info form state
// ---------------------------------------------------------------------------
export interface PropertyInfo {
  propertyType: string;
  bedrooms: string;
  yearBuilt: string;
  description: string;
}

export const PROPERTY_TYPES = [
  'House',
  'Flat',
  'Bungalow',
  'Commercial',
  'Other',
];

// Room options for assessment room metadata (optional field)
export const ROOM_OPTIONS = [
  'Kitchen',
  'Bathroom',
  'Bedroom',
  'Living Room',
  'Hallway',
  'Exterior',
  'Roof',
  'Basement',
  'Garage',
  'Utility',
] as const;

export type RoomOption = (typeof ROOM_OPTIONS)[number];

export interface RoomMetadata {
  room?: string;
  floor?: number;
  dimensions?: string;
  orientation?: string;
}

// ---------------------------------------------------------------------------
// Initial steps
// ---------------------------------------------------------------------------
export const INITIAL_STEPS: AssessmentStep[] = [
  {
    id: 'property_info',
    title: 'Property Information',
    description: 'Basic details about the property',
    icon: 'home',
    status: 'pending',
    required: true,
  },
  {
    id: 'video_walkthrough',
    title: 'Video Walkthrough',
    description: 'Record a video or add photos below',
    icon: 'videocam',
    status: 'pending',
    required: true,
  },
  {
    id: 'photos',
    title: 'Property Photos',
    description: 'Add up to 10 photos instead of or alongside a video',
    icon: 'photo-camera',
    status: 'pending',
    required: false,
  },
  {
    id: 'manual_notes',
    title: 'Manual Notes',
    description: 'Add observations and context',
    icon: 'edit-note',
    status: 'pending',
    required: false,
  },
  {
    id: 'review',
    title: 'Review & Submit',
    description: 'Review assessment before submitting',
    icon: 'fact-check',
    status: 'pending',
    required: true,
  },
];
