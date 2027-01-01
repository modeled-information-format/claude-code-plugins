# harbor

Keeps a log of short entries, such as the weather or the ships that came in. Everything stays in a file
on your computer.

You need Node.js 22 or later. In the project folder, run this once, so that `harbor` works everywhere:

```bash
npm link
```

Then write an entry, and list what you have:

```bash
harbor add "Fog at dawn" --tag weather
harbor list
```

New here? Follow [your first log](docs/tutorials/your-first-log.md). For everything else, see
[the documents](docs/README.md).
