<h1 align="center">MUSTMAKE</h1>
<p align="center">
  <img src="frontend/assets/images/favicon.png" alt="MustMake" width="120">
</p>

MustMake is a full-stack fitness tracker for logging workouts, following daily consistency, and monitoring exercises with the camera. It combines a static HTML/CSS/JavaScript frontend with an Express and MongoDB backend.

## Open Source and License

MUSTMAKE is open source. The project source code is available in this repository and is licensed under the [MIT License](LICENSE). The license grants broad rights to use, modify, distribute, sublicense, and sell copies, subject to its notice and conditions. Third-party dependencies and services remain subject to their own licenses and terms; the MIT License does not grant rights to user account data or imply permission to use MUSTMAKE trademarks as an endorsement.

## Core Features

- Camera-based exercise monitoring powered by MediaPipe Pose Landmarker
- Rep, jump, and plank-duration tracking for supported exercises, with strict and forgiving detection modes
- AI-monitor session controls: live count/duration, pose feedback, camera preferences, and workout review/save
- Manual workout entry, daily dashboard, workout history, streaks, and deleted-workout support
- Profiles, account settings, privacy controls, profile photos, and exercise-reminder email preferences
- Competitions/follower-style account connections and public profile search
- Email OTP and Google OAuth authentication

## Security Architecture

- Session JWTs are stored in HttpOnly cookies and verified with HS256; the middleware validates user IDs and session versions
- Production session cookies are Secure and `SameSite=None`; unsafe HTTP methods are restricted by allowed-origin/CSRF checks
- Passwords are hashed; OTPs are hashed, expiring, rate-limited, and atomically consumed
- Google OAuth state is random, cookie-bound, short-lived, constant-time compared, and single-use
- Helmet security headers, CSP, a camera-only Permissions Policy, and JSON body limits are configured
- Workout and competition mutations are scoped to the authenticated owner

## Tech Stack

| Area | Technology |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript, MediaPipe Tasks Vision |
| Backend | Node.js, Express 5 |
| Database | MongoDB, Mongoose |
| Authentication | JWT cookies, Google OAuth 2.0, email OTP |
| Email/storage | Resend or Gmail/Nodemailer, Cloudinary |
| Deployment | Vercel configuration for the frontend and backend |

## Repository Structure

```text
MUSTMAKE/
├── backend/
│   ├── app.js                 Express middleware and route registration
│   ├── server.js              MongoDB connection and local listener
│   ├── api/index.js           Vercel backend entry point
│   ├── routes/                REST API route definitions
│   ├── controllers/           HTTP request handling
│   ├── services/              Auth, streak, email, and workout logic
│   ├── middleware/            JWT auth, origin checks, OAuth state
│   ├── models/                Mongoose models
│   ├── config/                MongoDB, Passport, URLs, and exercise catalog
│   └── tests/*.test.js        Backend Node test suite
├── frontend/
│   ├── pages/                 Application and exercise pages
│   ├── js/core/               Backend URL and auth guards
│   ├── js/shared/             Shared UI and session modules
│   ├── js/features/           Auth, exercises, profile, workouts, competition
│   ├── assets/                CSS, images, and audio
│   ├── scripts/               Exercise-page generator
│   └── tests/*.test.mjs       Frontend Node test suite
├── SECURITY.md
└── Readme.md
```
## API Overview

The backend exposes REST endpoints under `/api` for:

- `/api/auth/*` — OTP login/signup, current session, logout, and Google OAuth
- `/api/profile/*` and `/api/account` — profiles, first-details, privacy, uploads, and account deletion
- `/api/workouts/*` — create, dashboard, today, streak, history, and delete workouts
- `/api/competition/*` — add, remove, and list competitors
- `/api/users/*` — user search and public profiles
- `/api/exercises` — the backend exercise catalog
- `/api/settings/email-notifications` — email reminder preferences
- `/api/cron/exercise-reminders` — authorized reminder scheduler endpoint

`GET /` returns a backend health-style status response.

## Feel free to open pull request

<details>
<summary><strong>Local Setup</strong></summary>

Run the following setup commands from the repository root.

1. Install backend dependencies:

```bash
npm --prefix backend install
```

2. Create `backend/.env` from `backend/.env.example` and set the required values:

```dotenv
MONGO_URI=
JWT_SECRET=
```

Configure the remaining variables only for the corresponding integrations:

```dotenv
BACKEND_URL=http://localhost:4000
FRONTEND_URL=http://localhost:5500
RESEND_API_KEY=
EMAIL_FROM=
EMAIL_PROVIDER=resend
CRON_SECRET=
TRUST_PROXY=false
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://localhost:4000/api/auth/google/callback
CLOUDINARY_URL=
GMAIL_USER=
GMAIL_APP_PASSWORD=
```

`FRONTEND_URL` and `BACKEND_URL` are allowlisted/used by the redirect and CORS configuration. The local frontend is served on port `5500` by the command below.

3. Start the backend:

```bash
npm --prefix backend start
```

The API listens on `http://localhost:4000` by default.

4. Generate the frontend exercise pages:

```bash
npm --prefix frontend run build
```

5. Serve the frontend from a second terminal:

```bash
python3 -m http.server 5500 --directory frontend
```

Open `http://localhost:5500/pages/index.html`. The frontend detects localhost and sends API requests to `http://localhost:4000`.

</details>

<details>
<summary><strong>Tests</strong></summary>

Run the backend suite from the repository root:

```bash
npm --prefix backend test
```

Run the frontend Node test suite from the repository root:

```bash
node --test frontend/tests/*.test.mjs
```

</details>

