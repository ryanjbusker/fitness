# Lap 2027

A private fitness tracker for one person. The year is one lap of a track, with lanes for gym days, weight and food.

- `server.js` handles sign-in, saving data and the scale intake
- `garmin.js` reads Garmin Connect through the official Personal API
- `public/` holds the screens
- `render.yaml` describes the Render web service and database
- `npm test` needs `DATABASE_URL` set to an empty, throwaway database
- `npm run demo` builds `demo/preview.html` with sample data

Points, rewards and reminders: `reminders.js` sends gym and food nudges through web push. Its keys are created on first start and kept in the database.

Secrets (`APP_PASSWORD`, `GARMIN_API_KEY`) live only in Render, under Environment. No health data is stored in this repo.
