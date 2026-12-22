# Code quality with SonarQube

The repository is analysed by a SonarQube server with the project key `retroquack`. The analysis reads the coverage reports of every workspace, so they are produced first.

```mermaid
flowchart LR
    T[vitest --coverage in shared, server and client] --> L[coverage/lcov.info per workspace]
    P[pytest-cov in tools/pixelart] --> X[coverage.xml]
    L --> S[sonar-scanner in Docker]
    X --> S
    S --> Q[SonarQube server]
```

## Run it

1. Start a SonarQube server and create an analysis token for the project `retroquack`.
2. Install the Python test dependencies once: `pip install -r tools/pixelart/requirements.txt` (the repository `.venv` is used when present).
3. Export the token and run the script from the repository root: `SONAR_TOKEN=<token> npm run sonar`.

The script runs `npm run coverage`, then the `sonarsource/sonar-scanner-cli` image with the repository mounted. It needs Docker and reaches the server at `http://host.docker.internal:9000`; set `SONAR_HOST_URL` for another address. With `SKIP_COVERAGE=1` it reuses the reports of the last run. The token is read from the environment only and is never stored in the repository.

## Coverage on its own

`npm run coverage` writes `coverage/lcov.info` in `shared`, `server` and `client`, and `coverage.xml` at the root. A plain `npm test` collects no coverage. All of these outputs are ignored by git.

## Configuration

`sonar-project.properties` at the root lists the sources, the test files, the exclusions and the report paths. Test files live next to the code and are told apart by their name (`*.test.ts`, `*.test.tsx`) and by `tools/pixelart/tests`.
