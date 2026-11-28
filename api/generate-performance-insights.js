import { GoogleGenerativeAI } from '@google/generative-ai';
import { getBearerToken, getSupabaseAdmin, readBody, sendJson } from './_utils/emailjs.js';

const MODEL_NAMES = Array.from(new Set([
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
]));
const requestCounts = new Map();
const clean = (value, fallback = '') => String(value || fallback).replace(/\s+/g, ' ').trim();
const isOfficer = (profile) => profile?.role === 'municipal_officer' && profile?.status === 'active';
const clampText = (value, max = 700) => clean(value).slice(0, max);

const normalize = (raw) => {
  const source = raw && typeof raw === 'object' ? raw : {};
  const list = (value, max) => (Array.isArray(value) ? value : []).map((item) => clampText(item, 240)).filter(Boolean).slice(0, max);
  return {
    headline: clampText(source.headline || source.title, 180) || 'Performance comparison insight',
    summary: clampText(source.summary || source.description, 700),
    drivers: list(source.drivers, 4),
    recommendations: list(source.recommendations || source.recommended_actions, 4),
    limitations: list(source.limitations || source.data_limitations, 5),
  };
};

const extractJson = (text) => {
  const raw = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI response did not contain JSON');
  return JSON.parse(raw.slice(start, end + 1));
};

const generate = async (apiKey, evidence) => {
  const prompt = `You are an evidence-bound municipal tourism decision-support assistant. Return JSON only with keys headline, summary, drivers, recommendations, limitations.\n\nUse only the supplied evidence. Do not invent causes. Do not claim customer service, marketing quality, profitability, legal compliance, or visitor motivation unless that exact evidence is supplied. If customer-service evidence is absent, explicitly say it cannot be determined. Treat simulated ratings/evidence as simulated and never present them as genuine public feedback. Recommendations must be operational next steps tied to the listed metrics.\n\nEvidence:\n${JSON.stringify(evidence)}\n\nRequired JSON shape:\n{"headline":"...","summary":"...","drivers":["..."],"recommendations":["..."],"limitations":["..."]}`;
  let lastError;
  for (const modelName of MODEL_NAMES) {
    try {
      const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model: modelName });
      const result = await model.generateContent(prompt);
      return normalize(extractJson(result.response.text()));
    } catch (error) {
      lastError = error;
      const status = error?.status || error?.statusCode || 0;
      if (![404, 429, 500, 502, 503].includes(Number(status))) throw error;
    }
  }
  const error = new Error('AI service temporarily unavailable');
  error.statusCode = 503;
  error.cause = lastError;
  throw error;
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  try {
    const token = getBearerToken(req);
    if (!token) return sendJson(res, 401, { error: 'Authentication required' });
    const admin = getSupabaseAdmin();
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData?.user?.id) return sendJson(res, 401, { error: 'Invalid session' });
    const { data: profile, error: profileError } = await admin.from('profiles').select('role,status').eq('id', userData.user.id).maybeSingle();
    if (profileError || !isOfficer(profile)) return sendJson(res, 403, { error: 'Performance AI is available to municipal officers only' });
    const now = Date.now();
    const bucket = requestCounts.get(userData.user.id) || { startedAt: now, count: 0 };
    if (now - bucket.startedAt >= 60000) requestCounts.set(userData.user.id, { startedAt: now, count: 1 });
    else if (bucket.count >= 5) return sendJson(res, 429, { error: 'Too many AI requests. Please try again later.' });
    else { bucket.count += 1; requestCounts.set(userData.user.id, bucket); }
    const body = await readBody(req);
    const evidence = body?.evidence;
    if (!evidence || typeof evidence !== 'object') return sendJson(res, 400, { error: 'Performance evidence is required' });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return sendJson(res, 503, { error: 'Performance AI is not configured' });
    const result = await generate(apiKey, evidence);
    return sendJson(res, 200, { ...result, generatedBy: 'Gemini · evidence-bound' });
  } catch (error) {
    console.error('Performance AI failed:', error instanceof Error ? error.message : 'unknown error');
    return sendJson(res, error?.statusCode || 500, { error: error?.statusCode === 503 ? 'The performance AI service is temporarily busy.' : 'Performance AI generation failed.' });
  }
}
