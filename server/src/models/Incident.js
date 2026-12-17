import mongoose from 'mongoose';

export const INCIDENT_STATUSES = [
  'REQUESTED',
  'OFFERED',
  'ASSIGNED',
  'ARRIVED',
  'TRANSPORTING',
  'HANDED_OVER',
  'CANCELLED',
  'NO_AMBULANCE',
];

export const ACTIVE_INCIDENT_STATUSES = [
  'REQUESTED',
  'OFFERED',
  'ASSIGNED',
  'ARRIVED',
  'TRANSPORTING',
];

export const EMERGENCY_TYPES = [
  'CARDIAC',
  'TRAUMA',
  'STROKE',
  'RESPIRATORY',
  'OTHER',
];

export const VALID_TRANSITIONS = {
  REQUESTED: ['OFFERED', 'NO_AMBULANCE', 'CANCELLED'],
  OFFERED: ['ASSIGNED', 'REQUESTED', 'OFFERED', 'NO_AMBULANCE', 'CANCELLED'],
  ASSIGNED: ['ARRIVED', 'CANCELLED'],
  ARRIVED: ['TRANSPORTING', 'CANCELLED'],
  TRANSPORTING: ['HANDED_OVER'],
  HANDED_OVER: [],
  CANCELLED: [],
  NO_AMBULANCE: ['REQUESTED', 'OFFERED', 'CANCELLED'],
};

export const SEVERITY_PRIORITY = {
  CRITICAL: 1,
  HIGH: 2,
  MODERATE: 3,
};

export const AGE_GROUPS = ['INFANT', 'CHILD', 'ADULT', 'SENIOR'];
export const CONSCIOUSNESS_LEVELS = ['ALERT', 'VERBAL', 'PAIN', 'UNRESPONSIVE'];
export const BREATHING_STATUSES = ['NORMAL', 'LABORED', 'ABSENT'];

const incidentSchema = new mongoose.Schema(
  {
    requesterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
    },
    isGuest: {
      type: Boolean,
      default: false,
    },
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },
    guestKeyHash: {
      type: String,
      default: null,
    },
    emergencyType: {
      type: String,
      enum: EMERGENCY_TYPES,
      required: true,
    },
    severity: {
      type: String,
      enum: ['CRITICAL', 'HIGH', 'MODERATE'],
      default: 'HIGH',
    },
    priorityRank: {
      type: Number,
      default: 2,
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxRetries: {
      type: Number,
      default: 3,
      min: 0,
    },
    nextRetryAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      maxlength: 250,
      default: '',
    },
    patientDetails: {
      ageGroup: {
        type: String,
        enum: [...AGE_GROUPS, null],
        default: null,
      },
      consciousness: {
        type: String,
        enum: [...CONSCIOUSNESS_LEVELS, null],
        default: null,
      },
      breathing: {
        type: String,
        enum: [...BREATHING_STATUSES, null],
        default: null,
      },
    },
    status: {
      type: String,
      enum: INCIDENT_STATUSES,
      default: 'REQUESTED',
      required: true,
      index: true,
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
        required: true,
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },
    offeredAmbulanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ambulance',
      default: null,
    },
    offerExpiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    declinedAmbulanceIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Ambulance',
      default: [],
    },
    assignedAmbulanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ambulance',
      default: null,
    },
    hospitalStatus: {
      type: String,
      enum: ['NONE', 'REQUESTED', 'ACCEPTED', 'DECLINED', 'NO_HOSPITAL'],
      default: 'NONE',
    },
    requestedHospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      default: null,
    },
    hospitalRequestedAt: {
      type: Date,
      default: null,
    },
    hospitalOfferExpiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    assignedHospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      default: null,
    },
    declinedHospitalIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Hospital',
      default: [],
    },
    bedReservedType: {
      type: String,
      enum: ['NONE', 'REGULAR', 'ICU'],
      default: 'NONE',
    },
    offeredAt: { type: Date, default: null },
    assignedAt: { type: Date, default: null },
    arrivedAt: { type: Date, default: null },
    transportingAt: { type: Date, default: null },
    handedOverAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

incidentSchema.index({ location: '2dsphere' });
incidentSchema.index({ status: 1, offerExpiresAt: 1 });
incidentSchema.index({ hospitalStatus: 1, hospitalOfferExpiresAt: 1 });
incidentSchema.index({ status: 1, retryCount: 1, priorityRank: 1, createdAt: 1 });
incidentSchema.index(
  { requesterId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      requesterId: { $type: 'objectId' },
      status: { $in: ACTIVE_INCIDENT_STATUSES },
    },
  }
);
incidentSchema.index(
  { guestKeyHash: 1 },
  {
    unique: true,
    partialFilterExpression: {
      guestKeyHash: { $type: 'string' },
      status: { $in: ACTIVE_INCIDENT_STATUSES },
    },
  }
);

export const Incident = mongoose.model('Incident', incidentSchema);
