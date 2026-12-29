import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ensureDatabaseInitialized } from './_lib/bootstrap.js';
import { isDatabaseConfigured } from './_lib/db.js';
import { getMailProviderStatus } from './_lib/mailer.js';
import type { FederalState } from '../shared/types.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  }

  const defaultState = (process.env.APP_DEFAULT_STATE || 'DE-RP') as FederalState;
  const mail = getMailProviderStatus();
  if (!isDatabaseConfigured()) {
    return res.status(200).json({
      ok: true,
      mode: 'demo',
      defaultState,
      mail,
      timestamp: new Date().toISOString(),
    });
  }

  try {
    await ensureDatabaseInitialized();
    return res.status(200).json({
      ok: true,
      mode: 'postgres',
      dbInitialized: true,
      defaultState,
      mail,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('health db init error:', err);
    return res.status(503).json({
      ok: false,
      mode: 'postgres',
      dbInitialized: false,
      error: 'Datenbankverbindung fehlgeschlagen.',
      defaultState,
      mail,
      timestamp: new Date().toISOString(),
    });
  }
}
