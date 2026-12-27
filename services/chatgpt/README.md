<h1>
  <img src="brand/logo.svg" width="44" height="44" align="absmiddle" alt=""> ChatGPT Service
</h1>

<p>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="brand/banner.png">
    <img src="brand/banner.gif" width="800" alt="ChatGPT Service, a Spring Boot API in front of OpenAI: the requests it takes to send a message, continue a chat and make an image.">
  </picture>
</p>

<p>
  <a href="src/main/java"><img src="https://img.shields.io/badge/Java%2022-code-FFCDB8?style=flat-square&labelColor=17121F&logo=openjdk&logoColor=FFCDB8" alt="Written in Java 22"></a>
  <a href="pom.xml"><img src="https://img.shields.io/badge/Spring%20Boot%203-server-FFCDB8?style=flat-square&labelColor=17121F&logo=springboot&logoColor=FFCDB8" alt="Runs on Spring Boot 3"></a>
  <a href="pom.xml"><img src="https://img.shields.io/badge/Maven-build-FFCDB8?style=flat-square&labelColor=17121F&logo=apachemaven&logoColor=FFCDB8" alt="Built with Maven"></a>
  <a href="Dockerfile"><img src="https://img.shields.io/badge/Docker-run-FFCDB8?style=flat-square&labelColor=17121F&logo=docker&logoColor=FFCDB8" alt="Runs in Docker"></a>
  <a href="../../.flox/env/manifest.toml"><img src="https://img.shields.io/badge/Flox-dev%20env-FFCDB8?style=flat-square&labelColor=17121F" alt="Developed and checked with Flox"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/PolyForm%20Shield%201.0.0-license-FFCDB8?style=flat-square&labelColor=17121F" alt="PolyForm Shield 1.0.0 license"></a>
</p>

ChatGPT Service is a modular service that exposes an API to interact with ChatGPT.

## Table of Contents

- [Features](#features)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [License](#license)

## Features

- **API Endpoints**: Provides endpoints to send interact with ChatGPT.
- **Docker Support**: Can be run in a Docker container.
- **Logging**: Logs information to the console.
- **Testing**: Includes unit tests for the service.

## Prerequisites

Before you begin, ensure you have met the following requirements:

- Java 22 or higher installed on your machine.
- Maven installed on your machine.

## Installation

**Clone the Repository**

```sh
git clone https://github.com/daily-coding-problem/dcp.git
cd dcp/services/chatgpt
```

**Install Dependencies**

```sh
mvn -ntp dependency:go-offline
```

## Configuration

**Environment Variables**

The settings are listed in [`.env.example`](.env.example). `mvn spring-boot:run` does not read a `.env` file, so export them in your shell. In Docker, [`compose.yaml`](../../compose.yaml) sets them.

## Usage

Start the whole system with Docker, as the [main README](../../README.md) shows, and follow this service with `docker compose logs -f chatgpt`.

Or start this service alone, without Docker:

```sh
mvn spring-boot:run
```

## Running Tests

Run the tests with the following command:

```sh
mvn test -Dspring.profiles.active=test
```

The merge check runs locally with [Bellows](https://github.com/cinderwood-labs/bellows), which builds the project with Maven and then runs the tests with the `test` profile on Temurin 22, using the [Flox](https://flox.dev) environment in this repository:

```sh
bellows verify --repository daily-coding-problem/dcp --base origin/main --profile local
```

It replaces a hosted GitHub Actions workflow and differs from it in three ways: nothing starts it by itself on a push or pull request, no result is shown beside a pull request, and it runs on the computer you start it on rather than on Ubuntu.

## License

This project is licensed under the [PolyForm Shield License 1.0.0](https://polyformproject.org/licenses/shield/1.0.0/) -- see [LICENSE](LICENSE) for details.
