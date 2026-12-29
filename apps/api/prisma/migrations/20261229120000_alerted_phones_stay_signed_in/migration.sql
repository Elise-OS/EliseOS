-- Alerts are only sent to signed-in phones and a session lasted 30 days: a relative who had no
-- reason to open the app for a month silently stopped receiving them. The phones that receive the
-- alerts today keep their session for a year, like the ones that sign in from now on.
UPDATE "Session" s
SET "expiresAt" = NOW() + INTERVAL '365 days'
WHERE s."expiresAt" > NOW()
  AND EXISTS (
    SELECT 1 FROM "PushSubscription" ps WHERE ps."sessionId" = s.id AND ps.enabled = true
  );
