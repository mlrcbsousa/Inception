# container stack

WordPress in three containers: nginx with TLS 1.2/1.3 on the only published port, php-fpm with WordPress, and MariaDB. Each service is built from its own Alpine Dockerfile and wired with docker compose. Personal learning project.

- **Docs:** https://mlrcbsousa.github.io/Inception/
- **Stack explorer:** https://mlrcbsousa.github.io/Inception/demo/ (step through a request, a first start or a crash, with the config line behind each step)

## Quick start

```bash
make            # srcs/.env with random passwords, certificates, build, start
make test       # check the running stack: TLS, ports, users, database, restart, persistence
make help       # every target
```

Then open https://msousa.localhost (trust `~/data/certs/msousa_CA.crt` to avoid the warning).

`make clean` removes only this stack; `make fclean` also deletes its data folders.

See [Usage](https://mlrcbsousa.github.io/Inception/usage/), [Architecture](https://mlrcbsousa.github.io/Inception/architecture/) and [Testing](https://mlrcbsousa.github.io/Inception/testing/).
