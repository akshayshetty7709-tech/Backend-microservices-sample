# Multi-service pipeline guide

## Architecture
```
Internet -> gateway (nginx :80) --/api/employees--> employee-service (:3000) --> PostgreSQL
                                 \--/api/attendance-> attendance-service (:3001) --> PostgreSQL
                                                       \--> employee-service (validates employee)
                                  employee-service ----> Redis (30 s cache of the employee list)
```
- Only the **gateway** is published on the host (dev `3000`, prod `3001`). PostgreSQL, Redis and both services are on a private Docker network.
- PostgreSQL data lives in a named volume (`pgdata`), so redeploys keep your data.
- Dev and prod are separate compose projects (`hrms-dev`, `hrms-prod`): separate containers, network and database volume.

## Pipeline
```
Checkout -> Test+coverage (each service) -> SonarQube -> Quality Gate
 -> Build 3 images -> (Trivy) -> Push to Docker Hub
 -> Deploy DEV -> manual approval -> Deploy PROD
```
Images: `<user>/hrms-gateway`, `<user>/hrms-employee-service`, `<user>/hrms-attendance-service`, all tagged `<build>-<git-sha>`.
`deploy.sh` waits until `/health`, `/health/employee` and `/health/attendance` all pass (employee/attendance checks include a DB ping),
and otherwise rolls the whole stack back to the last good tag.

## Project layout
```
Jenkinsfile  deploy.sh  docker-compose.yml  docker-compose.local.yml  sonar-project.properties  .env.example
db/init.sql
services/
  gateway/              nginx.conf + Dockerfile
  employee-service/     src/ test/ Dockerfile package.json   (pg, redis)
  attendance-service/   src/ test/ Dockerfile package.json   (pg)
```

## 1. Before the first run

**Jenkinsfile:** set `DOCKERHUB_USER`.

**Update the Jenkins secret file `backend-sample`** (the `.env`). It now needs the database settings too:
```
APP_ENV=dev-testing
APP_MESSAGE=Hello from the Jenkins injected .env file
POSTGRES_USER=hrms
POSTGRES_PASSWORD=<URL-safe password: letters, digits, - or _>
POSTGRES_DB=hrms
```
(Don't put `PORT`, `REGISTRY`, `TAG` or `HOST_PORT` in it; the pipeline and compose set those.) For real prod use a **different** secret file and password, and point `ENV_FILE_PROD_CRED` at it.

**Docker Hub:** the three repos are created on first push; make sure they are **public** (or run `docker login` once on the server).

**Free the ports on the server.** The old single-container stack is probably still using port 3000:
```bash
cd /home/ubuntu/Backend 2>/dev/null && docker-compose down || true
docker ps          # nothing should be publishing 3000 or 3001
```

**Server size.** Each environment runs 5 containers (about 1.2 GB of memory limits). Dev + prod together need a **t3.medium (4 GB)** or similar; a 1 GB micro instance will not cope. On a small box run **dev only**: build with the `DEPLOY_PROD` parameter unticked.

Everything else (Jenkins credentials, Docker on the Jenkins machine, Sonar webhook, SSH key on the server) is unchanged from the previous setup.

## 2. Try it
After a successful dev deploy (replace the host):
```bash
curl http://3.110.178.129:3000/health                 # gateway
curl http://3.110.178.129:3000/health/employee        # {"status":"ok","db":"up",...,"message":"Hello from the Jenkins..."}
curl http://3.110.178.129:3000/health/attendance
curl -i http://3.110.178.129:3000/api/employees       # first call X-Cache: MISS, second HIT (Redis)
curl -X POST http://3.110.178.129:3000/api/employees -d '{"name":"Meera","department":"Finance"}'
curl -X POST http://3.110.178.129:3000/api/attendance/check-in -d '{"employeeId":1}'
curl http://3.110.178.129:3000/api/attendance/1
```
Inspect the stack on the server:
```bash
cd ~/hrms/dev && docker compose -p hrms-dev ps        # or docker-compose
docker exec -it $(docker ps -qf name=hrms-dev-postgres) psql -U hrms -d hrms -c "select * from attendance;"
```

## 3. Run it all locally
```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.local.yml up --build
curl localhost:8080/api/employees
```
Unit tests per service (no Docker, no database needed): `cd services/employee-service && npm test`.

## 4. Adding another service
1. Create `services/<name>/` with a `Dockerfile` (copy an existing one) and code.
2. Add `<name>` to `SERVICES` (and `TEST_SERVICES` if it has tests) in the `Jenkinsfile`.
3. Add it to `docker-compose.yml` with `image: ${REGISTRY}/hrms-<name>:${TAG}` and a route in `services/gateway/nginx.conf`.
4. Add its `src` / `test` / `lcov.info` paths to `sonar-project.properties`.

## 5. Notes and limits
- **Schema changes:** `db/init.sql` only runs when the database volume is first created. For later changes add a migration tool (Flyway, node-pg-migrate) as a pipeline step; don't edit `init.sql` and expect it to apply.
- **Lockfiles:** Dockerfiles use `npm ci` when `package-lock.json` exists, else `npm install`. Run `npm install` once in each service folder and commit the lockfiles for reproducible builds.
- **Backups:** nothing backs up the `pgdata` volume. For anything real use RDS or scheduled `pg_dump`.
- **Rollback caveat:** rollback restores the previous *images*, not the database. Keep migrations backward-compatible.
- **Redis** is only a cache here; if it is down, the API still works (just slower).
