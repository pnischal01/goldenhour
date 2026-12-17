import { Server } from 'socket.io';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  authenticateToken,
  authenticateGuestToken,
  COOKIE_NAME,
  GUEST_COOKIE_NAME,
  parseCookieHeader,
} from '../middleware/auth.js';
import { Ambulance, Incident, IncidentEvent, ACTIVE_INCIDENT_STATUSES } from '../models/index.js';
import { canAccessIncident, sanitizeIncidentForUser } from '../utils/authorization.js';
import { computeIncidentEta, estimateEtaMinutes, getPopulatedIncident } from '../services/dispatchService.js';
import { registerRealtimeNotifier } from './bus.js';

const locationPayloadSchema = z.object({
  lng: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
});

function computeEta(incident) {
  const amb = incident.assignedAmbulanceId || incident.offeredAmbulanceId;
  const coords = amb?.location?.coordinates;
  if (!coords) return null;
  if (incident.status === 'TRANSPORTING' && incident.assignedHospitalId?.location?.coordinates) {
    return estimateEtaMinutes(coords, incident.assignedHospitalId.location.coordinates);
  }
  if (['OFFERED', 'ASSIGNED'].includes(incident.status)) {
    return estimateEtaMinutes(coords, incident.location?.coordinates);
  }
  return null;
}

export function attachSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientUrl,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake.headers.cookie || '');
      const token = cookies[COOKIE_NAME];
      const user = await authenticateToken(token);
      if (user) {
        socket.user = user;
        return next();
      }
      const guestToken = cookies[GUEST_COOKIE_NAME] || socket.handshake.auth?.guestToken;
      const guestUser = authenticateGuestToken(guestToken);
      if (guestUser) {
        socket.user = guestUser;
        return next();
      }
      return next(new Error('UNAUTHORIZED'));
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  registerRealtimeNotifier({
    async emitIncidentUpdate(incident) {
      if (!incident?._id) return;
      const room = `incident:${incident._id.toString()}`;
      const eta = await computeIncidentEta(incident).catch(() => computeEta(incident));
      // Strip patientDetails from room broadcast while OFFERED (unassigned driver may be listening)
      const roomIncident =
        incident.status === 'OFFERED'
          ? sanitizeIncidentForUser(incident, { role: 'driver', ambulanceId: 'unassigned' })
          : incident;
      io.to(room).emit('incident:updated', {
        incident: roomIncident,
        eta,
      });
      if (incident.isGuest) {
        io.to(`guest:${incident._id.toString()}`).emit('incident:updated', {
          incident,
          eta,
        });
      }
      if (incident.requesterId) {
        const reqId = incident.requesterId._id
          ? incident.requesterId._id.toString()
          : incident.requesterId.toString();
        io.to(`user:${reqId}`).emit('incident:updated', {
          incident,
          eta,
        });
      }
    },
    async emitDriverOffer(ambulanceId, incident) {
      const eta = await computeIncidentEta(incident).catch(() => computeEta(incident));
      const sanitized = sanitizeIncidentForUser(incident, { role: 'driver', ambulanceId });
      io.to(`driver:${ambulanceId}`).emit('driver:offer', {
        incident: sanitized,
        eta,
      });
    },
    emitDriverLocation(incidentId, payload) {
      io.to(`incident:${incidentId}`).emit('incident:location', payload);
    },
    emitHospitalRequest(hospitalId, incident) {
      io.to(`hospital:${hospitalId}`).emit('hospital:request', { incident });
    },
    emitAdminUpdate(payload) {
      io.to('admin:dashboard').emit('admin:update', payload);
    },
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    if (user.role === 'guest') {
      socket.join(`guest:${user.guestIncidentId}`);
      socket.join(`incident:${user.guestIncidentId}`);
    } else {
      socket.join(`user:${user._id.toString()}`);
    }

    if (user.role === 'driver' && user.ambulanceId) {
      socket.join(`driver:${user.ambulanceId.toString()}`);
    }
    if (user.role === 'hospital' && user.hospitalId) {
      socket.join(`hospital:${user.hospitalId.toString()}`);
    }
    if (user.role === 'admin') {
      socket.join('admin:dashboard');
    }

    socket.on('incident:join', async ({ incidentId } = {}, ack) => {
      try {
        if (!incidentId) {
          ack?.({ ok: false, error: 'INVALID_INCIDENT_ID' });
          return;
        }
        const incident = await getPopulatedIncident(incidentId);
        if (!incident) {
          ack?.({ ok: false, error: 'INCIDENT_NOT_FOUND' });
          return;
        }
        if (!canAccessIncident(user, incident)) {
          ack?.({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const room = `incident:${incident._id.toString()}`;
        await socket.join(room);
        const events = await IncidentEvent.find({ incidentId: incident._id }).sort({ createdAt: 1 });
        const payload = {
          ok: true,
          incident: sanitizeIncidentForUser(incident, user),
          eta: await computeIncidentEta(incident),
          events,
        };
        socket.emit('incident:sync', payload);
        ack?.(payload);
      } catch {
        ack?.({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('incident:leave', ({ incidentId } = {}) => {
      if (incidentId) {
        socket.leave(`incident:${incidentId}`);
      }
    });

    socket.on('sync:active', async (_payload, ack) => {
      try {
        let query = null;
        if (user.role === 'guest') {
          query = { _id: user.guestIncidentId };
        } else if (user.role === 'requester') {
          query = { requesterId: user._id, status: { $in: ACTIVE_INCIDENT_STATUSES } };
        } else if (user.role === 'driver' && user.ambulanceId) {
          query = {
            $or: [
              { offeredAmbulanceId: user.ambulanceId, status: 'OFFERED' },
              {
                assignedAmbulanceId: user.ambulanceId,
                status: { $in: ['ASSIGNED', 'ARRIVED', 'TRANSPORTING'] },
              },
            ],
          };
        }

        if (!query) {
          ack?.({ ok: true, incident: null });
          return;
        }

        const active = await Incident.findOne(query).select('_id');
        if (!active) {
          const empty = { ok: true, incident: null, eta: null, events: [] };
          socket.emit('incident:sync', empty);
          ack?.(empty);
          return;
        }

        const incident = await getPopulatedIncident(active._id);
        await socket.join(`incident:${incident._id.toString()}`);
        const events = await IncidentEvent.find({ incidentId: incident._id }).sort({ createdAt: 1 });
        const payload = {
          ok: true,
          incident: sanitizeIncidentForUser(incident, user),
          eta: await computeIncidentEta(incident),
          events,
        };
        socket.emit('incident:sync', payload);
        ack?.(payload);
      } catch {
        ack?.({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('driver:location', async (data, ack) => {
      try {
        if (user.role !== 'driver' || !user.ambulanceId) {
          ack?.({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        const parsed = locationPayloadSchema.safeParse(data);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }

        const { lng, lat } = parsed.data;
        const ambulance = await Ambulance.findByIdAndUpdate(
          user.ambulanceId,
          {
            $set: {
              location: { type: 'Point', coordinates: [lng, lat] },
              lastLocationAt: new Date(),
            },
          },
          { returnDocument: 'after' }
        );

        if (ambulance?.activeIncidentId) {
          const incident = await getPopulatedIncident(ambulance.activeIncidentId);
          if (incident && ACTIVE_INCIDENT_STATUSES.includes(incident.status)) {
            const eta = await computeIncidentEta(incident);
            io.to(`incident:${incident._id.toString()}`).emit('incident:location', {
              incidentId: incident._id.toString(),
              ambulanceId: ambulance._id.toString(),
              callSign: ambulance.callSign,
              coordinates: [lng, lat],
              eta,
              updatedAt: ambulance.lastLocationAt,
            });
          }
        }

        ack?.({ ok: true, coordinates: [lng, lat] });
      } catch {
        ack?.({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });
  });

  return io;
}
