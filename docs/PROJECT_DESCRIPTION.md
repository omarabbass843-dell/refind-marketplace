# CS425 Team Project: Service-Oriented System

Service-Oriented Computing. Converted from `CS425_Team_Project_Description.pdf`.

## 1. Project

Each team builds one service-oriented system with a Next.js frontend, an API Gateway and an Authentication Service. These three components are shared by the team and do not count toward anyone's individual work.

## 2. Each student delivers

- At least 2 NestJS microservices of their own, each with its own MongoDB database.
- One real-time feature, different from every teammate's, so a team of 5 has 5 different real-time features. Each feature uses one of the five lab methods: HTTP short polling, long polling, WebSockets, webhooks, or SSE.
- Next.js pages using all four rendering methods: CSR, SSR, SSG and ISR.
- All NestJS building blocks in their services: controller, service, module, pipes, interceptor, DTO and guard.
- Integration with at least one teammate's service, plus detailed documentation of their own work (see Section 4).

## 3. Deployment

All microservices, the API Gateway, the Authentication Service and the frontend must be deployed online on any platform (for example Vercel). The discussion is held through the project's online URLs for all services, including the frontend, so every service must be reachable online during the discussion.

## 4. Documentation

Each student must write detailed documentation of their own work. It must contain:

1. Overview of the student's microservices and the purpose of each.
2. Architecture diagram showing the student's services, their databases, the API Gateway and the teammate services they integrate with.
3. API endpoints table per service: method, path, purpose, and a request and response example.
4. Database schemas: collections and their fields.
5. The real-time feature: the method used (short polling, long polling, WebSockets, webhooks or SSE), why it was chosen, the event flow, and how to test it.
6. Next.js pages and the rendering method each one uses (CSR, SSR, SSG or ISR), with the reason.
7. Where each NestJS component (controller, service, module, pipes, interceptor, DTO, guard) is used, with file names.
8. Integration with the teammate's service.
9. Deployment: the online URL of each service and of the frontend, the platform used, and the environment variable names (names only, no secrets).
10. How to run and test the work locally, with screenshots of the working features.

## 5. Grading

Individual contribution is what is graded, including the documentation. The total is 100%. The detailed grading criteria sheet is in `GRADING_CRITERIA.md`.

| Criterion | Weight (%) |
|---|---|
| Microservices (at least 2 NestJS services, each with its own MongoDB database) | 25 |
| Real-time feature (one method, different from every teammate's) | 20 |
| Next.js pages using CSR, SSR, SSG and ISR | 15 |
| NestJS building blocks (controller, service, module, pipes, interceptor, DTO, guard) | 15 |
| Online deployment of all services and the frontend | 15 |
| Integration with a teammate's service and detailed documentation | 10 |
| **Total** | **100** |
