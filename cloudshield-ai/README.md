# CloudShield AI

> **Monitor Every Project. Predict Every Expense. Optimise Every Resource. Protect Your Infrastructure.**

CloudShield AI is a full-stack, futuristic 3D Cloud Financial Intelligence & Protection Platform built for AWS project-level FinOps, predictive budget guarding, scoped Gemini AI assistants, and controlled dependency-aware service restoration.

---

## Technology Stack

- **Frontend**: React 19 (JSX), Vite, Tailwind CSS v4, Framer Motion, Three.js & React Three Fiber (`@react-three/fiber`, `@react-three/drei`), Recharts, Lucide React, React Router.
- **Backend**: Node.js (ES Modules), Express v5, JWT (`httpOnly` cookie + in-memory Bearer), `bcryptjs`, Helmet, CORS, Express Rate Limit, Zod validation.
- **Database**: Neon Serverless PostgreSQL via `pg` (with ordered SQL migrations, foreign keys, indexes, and transactional locking) + optional local `pg-mem` demo fallback when `DATABASE_URL` is unset.
- **AI**: Google Gemini API (`@google/genai`) executed strictly server-side with deterministic FinOps context injection.
- **AWS Integration**: AWS SDK v3 (`@aws-sdk/client-sts`, `client-cost-explorer`, `client-cloudwatch`, `client-ec2`, `client-elastic-load-balancing-v2`) using cross-account IAM Role `AssumeRole`.

---

## Architecture Overview

```
cloudshield-ai/
  frontend/                 # Futuristic 3D Cloud Command Centre UI
    src/
      components/3d/        # R3F 3D topology + WebGL CSS orbital fallback
      components/common/    # Animated counters, status/data-mode badges
      components/layout/    # Floating Command Dock & AppShell
      components/projects/  # Scoped AI chat & controlled restoration panels
      pages/                # Landing, Auth, Command Centre, Projects, Project Environment, AWS Bridge, Blast Radius, Reports/Audit
  backend/
    src/
      config/               # Env config & Neon pg Pool (+ explicit local demo pg-mem engine)
      database/             # Migration runner & idempotent demo seed
      middleware/           # JWT auth, RBAC, centralized error handler
      services/
        aws/                # STS AssumeRole, Cost Explorer, CloudWatch, EC2/EBS/ELB
        billing/            # Deterministic budget evaluation (50/75/90/100/120/130%)
        forecasting/        # Daily burn rate & budget exhaustion projection
        optimisation/       # Multi-signal forgotten resource detector
        gemini/             # Server-side scoped Gemini AI assistant & summaries
        protection/         # Intelligent Budget Guard (Monitor/Assisted/Autonomous)
        restoration/        # Dependency-ordered estimates, budget revision, restart
        analytics/          # Cross-project blast-radius graph
  database/
    migrations/             # 001_init.sql, 002_indexes.sql
```

---

## Setup & Installation

### 1. Install Dependencies
```bash
npm install
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` in the repository root:
```env
DATABASE_URL=postgresql://<user>:<password>@<neon-host>/<db>?sslmode=require
ALLOW_LOCAL_DEMO_DB=true
JWT_SECRET=your-64-char-random-secret
GEMINI_API_KEY=your-google-gemini-api-key
GEMINI_MODEL=gemini-2.5-flash
AWS_REGION=us-east-1
AWS_DEMO_MODE=true
FRONTEND_URL=http://localhost:5173
PORT=5000
VITE_API_BASE_URL=http://localhost:5000/api
```

> **Google AI Studio / Cloud Secrets Note:** Enter `DATABASE_URL`, `JWT_SECRET`, and `GEMINI_API_KEY` in your server-side secrets manager. Never place `GEMINI_API_KEY` or `JWT_SECRET` in `VITE_*` variables or frontend code.

### 3. Neon PostgreSQL Setup & Migrations
1. Create a database on [Neon](https://neon.tech) and copy the pooled or direct PostgreSQL connection string into `DATABASE_URL`.
2. Run database migrations and demo seed:
```bash
npm run migrate
npm run seed
```
*(If `DATABASE_URL` is omitted and `ALLOW_LOCAL_DEMO_DB=true`, the backend boots an explicitly labelled local in-memory PostgreSQL demo engine for instant evaluation.)*

### 4. AWS Cross-Account IAM Configuration
CloudShield **never** asks for permanent IAM access keys. In the **AWS Bridge** page inside the app, copy the generated:
1. **Trust Relationship Policy** (scoped to your user's unique `sts:ExternalId`)
2. **Read-Only Monitoring Policy** (`ce:GetCostAndUsage`, `cloudwatch:GetMetricStatistics`, `ec2:DescribeInstances`, `ec2:DescribeVolumes`, `elasticloadbalancing:DescribeLoadBalancers`, `tag:GetResources`)
3. **Optional Reversible Compute Protection Policy** (`ec2:StopInstances`, `ec2:StartInstances` conditioned on `aws:ResourceTag/CloudShieldEligible=true`)

### 5. Run Locally
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/health`

---

## Demo Mode

Click **Explore Demo** on the Landing Page or **Launch Interactive Demo Mode** on the Auth page to provision 4 clearly labelled simulated projects:
- **EcoTrack** — Budget `$50` / Actual `$32` (`healthy`, includes unattached EBS finding)
- **Project Alpha** — Budget `$30` / Actual `$39` (`protected` mode: 2 non-critical EC2 instances stopped, `rds-alpha-core` protected)
- **Project Beta** — Budget `$100` / Actual `$41` (`healthy`, includes idle `c6i.large` finding & shared `alb-beta-edge`)
- **Project Gamma** — Budget `$25` / Actual `$8` (`healthy`, includes idle NAT gateway finding)

---

## Testing & Production Build

Run backend unit & integration tests (Vitest + Supertest):
```bash
npm test
```

Build the frontend for production:
```bash
npm run build
```

---

## Security & Operational Disclaimers

- Crossing a CloudShield budget threshold does **not** guarantee AWS will suspend or restrict your AWS account.
- CloudShield cannot independently reverse an AWS-initiated account suspension.
- AWS Cost Explorer telemetry typically lags 8–24 hours behind real-time usage.
- Databases (`RDS`, `DynamoDB`), persistent storage (`EBS`, `S3`), shared infrastructure, and `production-critical` resources are never automatically stopped or deleted.
