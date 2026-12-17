import mongoose from 'mongoose';

export const AMBULANCE_STATUSES = ['AVAILABLE', 'OFFERED', 'BUSY', 'OFFLINE'];

const ambulanceSchema = new mongoose.Schema(
  {
    callSign: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    vehicleType: {
      type: String,
      enum: ['ALS', 'BLS'],
      default: 'ALS',
    },
    status: {
      type: String,
      enum: AMBULANCE_STATUSES,
      default: 'AVAILABLE',
      required: true,
    },
    activeIncidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      default: null,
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
    lastLocationAt: {
      type: Date,
      default: Date.now,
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

ambulanceSchema.index({ location: '2dsphere' });
ambulanceSchema.index({ status: 1 });

export const Ambulance = mongoose.model('Ambulance', ambulanceSchema);
