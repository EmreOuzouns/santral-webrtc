import { Router } from 'express';

interface StoredPhrase {
  id: string;
  labelTr: string;
  category: 'custom';
  createdAt: string;
}

export const phraseRoutes = Router();

const phrases: StoredPhrase[] = [];
const counters = {
  cacheHits: 0,
  claudeHits: 0,
};

phraseRoutes.get('/phrases', (_req, res) => {
  res.json({
    ok: true,
    phrases,
    cacheHits: counters.cacheHits,
    claudeHits: counters.claudeHits,
  });
});

phraseRoutes.post('/phrases', (req, res) => {
  const labelTr = String(req.body?.labelTr || '').trim();
  if (!labelTr) {
    res.status(400).json({ ok: false, error: 'labelTr alanı zorunludur.' });
    return;
  }

  const phrase: StoredPhrase = {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    labelTr,
    category: 'custom',
    createdAt: new Date().toISOString(),
  };
  phrases.push(phrase);
  res.status(201).json({ ok: true, phrase });
});

phraseRoutes.delete('/phrases/:id', (req, res) => {
  const idx = phrases.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ ok: false, error: 'İfade bulunamadı.' });
    return;
  }
  phrases.splice(idx, 1);
  res.json({ ok: true });
});
