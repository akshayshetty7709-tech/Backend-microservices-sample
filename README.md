# HRMS Backend (multi-service sample)

Gateway (nginx) + employee-service + attendance-service + PostgreSQL + Redis, deployed by a Jenkins pipeline.
**Start with `docs/PIPELINE.md`.**

> The sections below describe the first, single-service pipeline and are kept for reference.

# HRMS Backend – pipeline test project

Tiny Node.js API (no npm dependencies) built to exercise **every stage** of `Jenkinsfile-Sonar-Backend`.

| Pipeline stage | What in this project proves it works |
|---|---|
| Checkout for Sonar Scan | Repo has a `dev-testing` branch Jenkins can clone over SSH |
| SonarQube Analysis | `src/` + `test/` JS files are scanned (project key `hrms-backend`) |
| Quality Gate | Small clean code passes; see "Make the gate fail" below |
| Clone Repository | Code appears in `/home/ubuntu/Backend` on the server |
| Add Environment File | `curl /health` returns your `.env` values |
| Deploy with Docker Compose | Container `hrms-backend` is running on port 3000 |

## 1. Push to GitHub
```bash
cd Backend
git init -b dev-testing
git add . && git commit -m "Initial sample backend"
git remote add origin git@github.com:HRMsOwn/Backend.git
git push -u origin dev-testing
```
(`.env` is git-ignored on purpose – the pipeline injects it.)

## 2. Prerequisites checklist
**Jenkins**
- Plugins: SSH Agent, SonarQube Scanner, Credentials Binding, Pipeline
- Credentials: `hrms-dev-key` (SSH private key, must have read access to the GitHub repo AND be authorized on the ubuntu server), `env-hrms` (Secret file – upload `.env.example` content)
- Manage Jenkins > Tools > SonarQube Scanner installation named exactly `SonarScanner`
- Manage Jenkins > System > SonarQube servers: name exactly `SonarQube`, URL + token
- Jenkins agent needs `git` and `ssh`/`scp`

**SonarQube**
- Webhook: Administration > Configuration > Webhooks > `<JENKINS_URL>/sonarqube-webhook/` (without it `waitForQualityGate` hangs 5 min then aborts)

**Target server (ubuntu@3.220.205.180)**
- Docker + `docker-compose` (v1 binary!) installed, `ubuntu` user in the `docker` group
- `git` installed; the key forwarded by `ssh -A` must have GitHub access
- Security group allows SSH from Jenkins and TCP 3000 from you

## 3. Run
Create a Pipeline job from `Jenkinsfile-Sonar-Backend` and build.

## 4. Verify
```bash
curl http://3.220.205.180:3000/health
# {"status":"ok","env":"dev-testing","message":"Hello from the Jenkins injected .env file"}
curl http://3.220.205.180:3000/api/employees
ssh ubuntu@3.220.205.180 "ls -la /home/ubuntu/Backend/.env && docker ps"   # .env should be -rw-------
```
If `message` says `ENV FILE NOT LOADED`, the env stage failed.

## 5. Make the gate fail (to prove it blocks deploys)
Add this to `src/app.js`, push, rebuild – the pipeline should stop at "Quality Gate" and NOT deploy:
```js
const password = "admin123";            // hardcoded credential (vulnerability)
function dupe(a){ if(a==1){return 1}else{return 1} }  // bug / code smell
eval("1+1");                            // security hotspot
```
(Whether it fails depends on your gate; the default "Sonar way" fails on new vulnerabilities/bugs rating worse than A.)

## Local check (no Jenkins)
```bash
npm test
cp .env.example .env && docker-compose up --build -d && curl localhost:3000/health
```

> Production pipeline: see `Jenkinsfile` and `docs/PIPELINE.md` (the sections above describe the first, simpler pipeline).
