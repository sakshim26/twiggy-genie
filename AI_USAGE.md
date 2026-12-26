# AI Usage Disclosure

## Project

Twiggy Genie — India AI Open, AI Engineer Build

Participant: Sakshi Mishra

## AI Assistance During Development

ChatGPT was used extensively as a development assistant throughout the project.

AI assistance included:

- Interpreting the problem statement and planning implementation milestones.
- Designing the application architecture and database schema.
- Generating and iterating on TypeScript, Next.js and PostgreSQL implementations.
- Designing the authenticated MCP server and agent tool orchestration.
- Developing deterministic guardrails and confirmation workflows.
- Producing frontend components and user experience improvements.
- Generating integration tests and evaluation scripts.
- Analyzing test failures, deployment warnings and performance bottlenecks.
- Preparing documentation and deployment instructions.

## Participant Responsibilities

I worked through the implementation incrementally and was responsible for:

- Selecting the project direction, application features and implementation priorities.
- Configuring the local development environment, database and model providers.
- Applying generated implementations and managing the repository.
- Executing migrations, builds, integration tests and evaluation runs.
- Manually testing the application, including multilingual input, group ordering and confirmation behavior.
- Providing observed failures and test outputs for debugging.
- Configuring the public Vercel deployment and environment variables.
- Verifying production MCP functionality and comparing deployment performance.
- Reviewing and committing the resulting changes.

AI-generated implementations were evaluated through testing and manual verification rather than accepted solely on the basis of generated explanations.

## Runtime AI Usage

The application uses Google Gemini and Groq through the Vercel AI SDK.

Runtime language models interpret food requests, select permitted tools and generate conversational responses.

They are not trusted as the sole authority for dietary safety, prices, cart totals, spending restrictions or order confirmation.

Those responsibilities remain with deterministic backend services and verified database state.

## AI Engineering Judgment

Key design decisions include:

1. Using an actual authenticated MCP server rather than simulated tool activity.
2. Separating probabilistic language understanding from deterministic commerce execution.
3. Keeping order placement outside unrestricted model tool access.
4. Using grounded catalogue data and excluding untrusted restaurant descriptions.
5. Introducing provider fallback, deterministic fast paths and verified cart recovery.
6. Evaluating actual application behavior with independently checked backend state.
7. Preserving unsuccessful evaluation results and documenting limitations.
8. Optimizing infrastructure placement and measuring observed performance before and after the change.

## Evaluation Integrity

The evaluation reports retain successful cases, failures, review cases, unavailable results and infrastructure errors.

Targeted retest results are not presented as full-dataset accuracy.

All orders and deliveries are simulated, and reported model costs are estimates rather than verified billing records.

## Accountability

AI assistance was used openly throughout development. The final submission, configuration, testing evidence, repository history and deployment are managed by the participant.

## Final optimization and verification

AI assistance was used to review agent routing, propose deterministic
discovery improvements, implement the optional restaurant exploration
interface, and design regression tests.

The developer reviewed and applied the changes, ran the integration
tests and evaluation scripts, inspected the browser behavior, and
verified the generated reports.

Manual review also identified inappropriate allergy-relaxation wording
in an LLM response despite its passing automated score. This motivated
a deterministic safety improvement rather than a change to the scoring
criteria.
