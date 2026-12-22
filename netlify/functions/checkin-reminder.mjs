// Netlify Scheduled Function: triggers daily at 10:30 AM IST (05:00 UTC)
export const config = {
  schedule: '0 5 * * *',
};

export default async function handler() {
  const siteUrl = process.env.URL || process.env.DEPLOY_PRIME_URL;
  const cronSecret = process.env.CRON_SECRET;

  if (!siteUrl || !cronSecret) {
    console.error('Scheduled reminder skipped: URL or CRON_SECRET missing.');
    return new Response('Missing configuration', { status: 500 });
  }

  const endpoint = `${siteUrl.replace(/\/$/, '')}/api/cron/checkin-reminder`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cronSecret}`,
    },
  });

  const text = await res.text();
  console.log('10:30 AM IST reminder result:', res.status, text);
  return new Response(text, { status: res.status });
}
