# Student Attendance

Computer Engineering department attendance and semester fines web application.

- [System design](Attendance-Planning.md)
- [Implementation plan](docs/superpowers/plans/2026-12-20-attendance-web-app.md)

Use this directory as the project root for future work. The selected development approach is subagent-driven development with review after each task. Implementation is pending authorization. Name-only QR scanning is planned for a later release.

## Open-source and GitHub deployment plan

See [hosting options, setup and release checks](docs/Open-Source-Deployment.md). GitHub, Cloudflare Workers and D1 Free are selected. [MIT License](LICENSE) · Copyright (c) 2026 Jwindar. No deployment has been performed.

Current hosting requirement: zero recurring cost, easy GitHub deployment and at least 24 months of records per closed semester. See route D in the linked proposal. Use Cloudflare Workers with static assets and D1 Free. Verify capacity and recovery before live use.
