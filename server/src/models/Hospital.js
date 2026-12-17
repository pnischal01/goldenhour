import mongoose from 'mongoose';

export const SPECIALTIES = [
  'CARDIAC',
  'TRAUMA',
  'STROKE',
  'RESPIRATORY',
  'PEDIATRIC',
  'GENERAL',
];

const hospitalSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    specialties: {
      type: [String],
      enum: SPECIALTIES,
      default: ['GENERAL'],
    },
    totalBeds: {
      type: Number,
      required: true,
      min: 0,
      default: 20,
    },
    freeBeds: {
      type: Number,
      required: true,
      min: 0,
      default: 10,
    },
    totalIcuBeds: {
      type: Number,
      required: true,
      min: 0,
      default: 8,
    },
    freeIcuBeds: {
      type: Number,
      required: true,
      min: 0,
      default: 4,
    },
    acceptingPatients: {
      type: Boolean,
      default: true,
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
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

hospitalSchema.index({ location: '2dsphere' });

export const Hospital = mongoose.model('Hospital', hospitalSchema);
