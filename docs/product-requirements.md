# DevMemory --- End-to-End Business & Technical Requirements

**Document type:** Product Requirements Document (PRD) + Software
Requirements Specification (SRS) + Technical Architecture + Delivery
Plan\
**Version:** 1.1 — Irys Challenge 02 aligned\
**Date:** 15 December 2026\
**Product:** DevMemory\
**Positioning:** The shared intelligence layer for AI-powered software
teams.
**Hackathon track:** Challenge 02 — Open-Source Engineering & Building.

------------------------------------------------------------------------

## 0. Executive summary

DevMemory is a multi-tenant SaaS platform that gives software teams a
shared, permission-aware memory of their projects across developers,
coding assistants and repository activity.

A team may use Claude Code, Codex, Antigravity and other compatible MCP
clients. Each developer may have a different account and work in
separate conversations. DevMemory provides a common project context so
authorised agents can retrieve relevant architecture, decisions, API
contracts, implementation history, bugs, tasks and unresolved questions
without relying on another developer's chat history.

DevMemory uses **hybrid knowledge capture**:

1.  **Agent-driven capture:** connected AI agents explicitly retrieve
    and submit structured project knowledge through a remote MCP server.
2.  **Repository-driven capture:** GitHub events, commits, pull
    requests, diffs and CI outcomes provide independent evidence of what
    changed.

The platform correlates both sources. An agent's statement that it
changed an API is treated as a report until repository evidence verifies
the change. Subsequent changes can mark related knowledge as potentially
stale and identify dependent modules or tests for review.

Irys Stateful Swarms / Blackboard MCP is used as a persistent structured
agent-state and reasoning integration. PostgreSQL remains the
authoritative application database for users, organisations,
memberships, projects, permissions, canonical knowledge records, audit
events and integration mappings. Irys is not assumed to replace
transactional application storage or provide tenant isolation
automatically.

**Product promise:** Your team changes. Your AI tools change. Your
project intelligence does not have to start from zero.

### 0.1 What DevMemory is

-   A shared project knowledge layer for software teams.
-   A multi-tenant SaaS product with organisation, client and project
    boundaries.
-   An MCP server that exposes authorised project context to coding
    agents.
-   A repository intelligence pipeline that captures verified code
    changes.
-   A knowledge system that tracks provenance, confidence, status,
    versions and freshness.
-   A web application for developers, tech leads, project managers and
    administrators.

### 0.2 What DevMemory is not

-   Not a replacement for GitHub, GitLab, Jira or source control.
-   Not a general-purpose chatbot.
-   Not a tool that can silently read every private conversation in
    Claude, Codex or Antigravity.
-   Not an autonomous agent that safely edits production code without
    human approval.
-   Not a promise that every stored fact is always correct or current.
-   Not an assumption that all Irys data is automatically private,
    deletable or tenant-isolated.

### 0.3 Product principles

1.  **Project-scoped by default:** every knowledge read/write is
    authorised against an organisation and project.
2.  **Evidence over assertion:** preserve the difference between
    agent-reported and repository-verified facts.
3.  **Useful context, not context dumps:** retrieve only what is
    relevant to the current task.
4.  **Human control:** users can review, correct, supersede, archive and
    delete knowledge according to retention policy.
5.  **Explainability:** show where each important fact came from and
    when it was last verified.
6.  **Resilience:** temporary Irys, search or LLM failures must not lose
    accepted knowledge.
7.  **Vendor-neutral interfaces:** MCP and APIs reduce dependence on one
    coding assistant.
8.  **Secure by design:** treat agents, repository content and webhook
    payloads as untrusted input.

------------------------------------------------------------------------

# PART A --- BUSINESS REQUIREMENTS

## 1. Business problem

Software teams increasingly use multiple AI coding assistants. A typical
client project can involve several developers, multiple AI accounts,
different IDEs and long-running tasks.

Knowledge becomes fragmented across: - Individual AI conversations. -
Developer notes and local files. - Pull requests and commit messages. -
Issue trackers and project documents. - Architecture discussions. - API
contracts and code. - Human handovers.

This creates repeated explanations, duplicated investigations,
inconsistent implementation, outdated assumptions, missed dependencies
and slow onboarding.

### 1.1 Example problem

-   Developer A uses Claude Code to implement a payment API.
-   Developer B uses Codex the next day to implement the frontend.
-   Developer B cannot see Developer A's private Claude conversation.
-   Developer A changes the API response shape later.
-   Developer B may continue using the old response contract unless the
    change is communicated.

DevMemory should make the relevant project knowledge available to both
authorised developers and detect when the actual repository changes may
invalidate prior knowledge.

## 2. Target customers and users

### 2.1 Primary customer segments

1.  Software development agencies managing multiple client projects.
2.  Product engineering teams using several AI coding tools.
3.  Startups with small engineering teams and high AI-tool adoption.
4.  Enterprise engineering teams needing project-level access controls
    and auditability.

### 2.2 User personas

  -----------------------------------------------------------------------
  Persona                 Main needs              Key actions
  ----------------------- ----------------------- -----------------------
  Organisation owner      Manage organisation,    Create workspace,
                          billing and security    invite admins,
                                                  configure policies

  Organisation admin      Manage users and        Invite/remove members,
                          integrations            manage GitHub
                                                  installations

  Project lead / tech     Maintain project        Review decisions,
  lead                    knowledge quality       resolve conflicts,
                                                  inspect changes

  Developer               Avoid repeated context  Connect MCP, retrieve
                          sharing                 context, record
                                                  implementation

  QA engineer             Understand changes and  Review change events,
                          affected tests          record test evidence

  Client viewer           View approved project   Read permitted project
                          status                  knowledge and activity

  AI agent installation   Retrieve and submit     Call MCP tools using a
                          scoped knowledge        human-authorised
                                                  identity
  -----------------------------------------------------------------------

### 2.3 Jobs to be done

-   "When I start a task, give my AI assistant the current project
    context."
-   "When another developer continues my work, they should not need my
    chat history."
-   "When code changes, show which prior decisions, contracts and
    modules may be affected."
-   "When I manage several clients, keep each client's information
    isolated."
-   "When an AI reports a change, show whether the repository confirms
    it."
-   "When a fact is disputed or outdated, make that visible."

## 3. Value proposition

### 3.1 Functional value

-   Reduce repeated project explanations.
-   Improve handovers between developers and AI tools.
-   Reduce use of outdated API and architecture assumptions.
-   Make project decisions discoverable.
-   Speed up onboarding.
-   Improve traceability from a decision to implementation evidence.
-   Identify potentially affected code and tests after changes.

### 3.2 Business value hypotheses

These are hypotheses to validate, not guaranteed outcomes: - Less time
spent reconstructing project context. - Fewer avoidable integration
mistakes caused by stale assumptions. - Faster developer onboarding and
task handover. - Better visibility for tech leads across AI-assisted
work. - Better auditability for agencies managing multiple clients.

## 4. Product goals and non-goals

### 4.1 Goals

1.  Support multiple organisations, clients, projects and developers.
2.  Share authorised project knowledge across supported AI tools and
    separate AI accounts.
3.  Capture knowledge from agents and repositories.
4.  Integrate Irys persistent structured state through a controlled
    adapter.
5.  Provide a web dashboard for project intelligence.
6.  Preserve provenance and verification status.
7.  Detect potentially stale knowledge and suggest impact review.
8.  Prove tenant isolation and project permissions.

### 4.2 Non-goals for the first release

-   Full autonomous code editing.
-   Replacing issue trackers or project management systems.
-   Supporting every AI assistant and IDE at launch.
-   Full repository mirroring for every connected project.
-   Automatic approval or deployment of code.
-   Enterprise SSO, private-cloud deployment and advanced compliance
    certifications.
-   Guaranteed semantic correctness of every AI-extracted fact.

## 5. Product success metrics

Measure actual results using a repeatable benchmark. Do not invent
performance claims.

  -----------------------------------------------------------------------
  Metric                              Definition
  ----------------------------------- -----------------------------------
  Context retrieval precision         Relevant retrieved facts / all
                                      retrieved facts judged relevant or
                                      irrelevant

  Context coverage                    Required facts successfully
                                      retrieved / required facts in
                                      benchmark

  Provenance coverage                 Important knowledge records with
                                      valid source references / important
                                      records

  Verification rate                   Agent-reported implementation
                                      claims confirmed by repository
                                      evidence

  Stale detection precision           Correct stale flags / all stale
                                      flags

  Change-impact precision             Correctly identified impacted
                                      components / all suggested
                                      components

  Task continuation success           Tasks correctly continued in a
                                      fresh agent session

  Retrieval latency                   Time from MCP request to usable
                                      response

  Capture reliability                 Accepted capture events persisted
                                      without loss

  Tenant isolation pass rate          Cross-tenant access attempts
                                      correctly denied

  Active project adoption             Projects with recurring agent and
                                      repository activity

  Weekly active developers            Developers using DevMemory in a
                                      week
  -----------------------------------------------------------------------

### 5.1 Initial benchmark

Build 15--30 repeatable tasks using a sample repository: - Retrieve
architecture and framework. - Retrieve an API contract. - Retrieve a
prior decision. - Continue an unfinished task in a fresh agent
session. - Detect a changed response field. - Identify likely dependent
frontend modules. - Detect contradictory knowledge. - Deny a user from
another project. - Deny a revoked agent token. - Recover after temporary
Irys unavailability.

Compare: A. AI without persistent project memory.\
B. AI with ordinary conversation context.\
C. AI using DevMemory.

Record model, prompt, repository revision, expected answer, actual
answer, latency, token/cost overhead and human grading rubric.

------------------------------------------------------------------------

# PART B --- SCOPE AND FUNCTIONAL REQUIREMENTS

## 6. Release scope

### 6.1 MVP --- required

-   User registration and sign-in.
-   Organisation workspace.
-   Invite a second developer.
-   Create multiple projects.
-   Project membership and roles.
-   GitHub repository connection for one or more repositories.
-   Initial repository analysis.
-   Remote MCP server.
-   Claude Code and Codex integration.
-   Antigravity integration through its supported MCP configuration,
    subject to version validation.
-   Core read/write MCP tools.
-   Agent-driven knowledge capture.
-   GitHub webhook capture for pushes and pull requests.
-   PostgreSQL canonical storage.
-   Irys Blackboard integration for persistent structured agent state.
-   Basic memory search.
-   Dashboard: projects, knowledge, agents, repository activity,
    changes.
-   Source attribution and verification status.
-   Project-level access enforcement and audit logs.
-   Basic change-impact flags.

### 6.2 Post-MVP

-   GitLab and Bitbucket.
-   VS Code extension.
-   Jira/Linear integrations.
-   Advanced graph visualisation.
-   More advanced semantic search and reranking.
-   CI test result ingestion.
-   Knowledge approval workflows.
-   SSO/SAML and SCIM.
-   Customer-managed keys and private deployment.
-   Usage-based billing and plan enforcement.
-   Advanced retention and compliance tooling.

## 7. Functional requirements

### FR-01 --- Authentication

-   Users can register and sign in.
-   Support secure session handling.
-   Users can sign out and revoke sessions.
-   Support invitation acceptance.
-   Support password reset or managed identity-provider flow.
-   MFA should be supported by the identity provider or added before
    enterprise rollout.
-   Record important authentication and security events.

**Acceptance criteria** - Unauthenticated users cannot access private
workspaces. - Revoked sessions and tokens are rejected. - User identity
is not accepted from arbitrary request-body fields.

### FR-02 --- Organisation management

-   A user can create an organisation.
-   An organisation has an owner and members.
-   Admins can invite, deactivate and change member roles.
-   Organisation members can belong to multiple organisations.
-   Organisation data is isolated from other organisations.

**Acceptance criteria** - A member of Organisation A cannot list
Organisation B's projects. - Removing a member revokes future access. -
Organisation ownership transfer is controlled and audited.

### FR-03 --- Client and project management

-   An organisation can create client records.
-   A client can have multiple projects.
-   A project can have multiple repositories.
-   A project can have multiple members and AI installations.
-   Project status, description, framework and metadata are
    configurable.
-   Projects can be archived.
-   Restricted projects can require explicit membership even for some
    organisation admins.

**Acceptance criteria** - Project membership is checked on every project
read/write. - Project A's knowledge cannot be retrieved through Project
B's identifier. - Archived projects cannot accept normal writes unless
explicitly reactivated.

### FR-04 --- Role-based access control

Initial roles: - Organisation owner. - Organisation admin. - Project
lead. - Developer. - Viewer.

Permissions should be granular: - `project.read` - `project.update` -
`knowledge.read` - `knowledge.create` - `knowledge.update` -
`knowledge.verify` - `knowledge.delete` - `repository.manage` -
`agent.manage` - `member.manage` - `audit.read`

An AI installation receives a subset of permissions derived from its
user and installation scopes. Never assume that an AI agent has
unrestricted organisation access.

### FR-05 --- Agent installation management

-   A user can create an agent installation for a supported tool.
-   Each installation has a unique identifier, owner, tool type, project
    scope and scopes.
-   Tokens can be rotated and revoked.
-   Dashboard shows last seen, tool type and project scope.
-   Installation can be disabled without deleting its historical events.
-   Credentials are stored as hashes where possible; plaintext secrets
    are shown only once.

### FR-06 --- MCP server

Provide a remote MCP endpoint using a supported HTTP transport,
preferably Streamable HTTP where supported by the client.

MCP tools must: - Authenticate every request. - Derive user,
organisation, project and installation identity from verified
credentials. - Validate input using strict schemas. - Enforce
permissions before data retrieval or mutation. - Return bounded,
relevant context. - Avoid returning secrets. - Attach source references
and freshness information. - Log security-relevant operations. -
Rate-limit and enforce request-size limits.

Initial tools:

  Tool                      Function
  ------------------------- -------------------------------------------------
  `list_projects`           List projects accessible to the caller
  `get_project_context`     Return context relevant to a task
  `search_project_memory`   Search project knowledge
  `record_observation`      Save a technical observation
  `record_decision`         Save an architecture or implementation decision
  `record_implementation`   Save an agent's implementation report
  `record_task`             Save an open/follow-up task
  `report_conflict`         Flag contradictory information

Later tools: - `get_related_changes` - `confirm_memory` -
`resolve_conflict` - `record_test_result` - `get_dependency_impact`

### FR-07 --- Context retrieval

The context retrieval pipeline should: 1. Authenticate the caller. 2.
Resolve permitted project scope. 3. Understand the task purpose and
optional file/module hints. 4. Search structured knowledge and
repository metadata. 5. Filter by project, status, access, freshness and
relevance. 6. Rank results. 7. Include source and verification details.
8. Return a bounded context package.

Context package sections: - Project overview. - Relevant architecture. -
Relevant decisions. - Relevant API contracts. - Relevant
modules/files. - Open tasks and known issues. - Recent related
changes. - Warnings and stale knowledge. - Sources and timestamps.

Do not return the entire project memory on every request.

### FR-08 --- Agent-driven knowledge capture

Agents can submit: - Observation. - Architecture decision. - API
contract. - Implementation report. - Bug. - Task. - Question. - Test
result. - Conflict.

Each record should include: - Project. - Type. - Title and structured
content. - Source type. - Agent installation and session reference, if
available. - Author identity. - Created time. - Confidence or extraction
quality. - Status. - Related files/commits/knowledge. - Schema version.

Agent-submitted claims are initially `reported` or `unverified` unless
independent evidence verifies them.

### FR-09 --- GitHub integration

-   Connect using a GitHub App with least-privilege repository
    permissions.
-   Select repositories explicitly.
-   Verify webhook signatures.
-   Deduplicate deliveries using delivery IDs.
-   Process events asynchronously.
-   Capture push and pull request metadata.
-   Retrieve only necessary changed-file and diff context.
-   Store commit SHA, PR number, branch, author, timestamps and file
    references.
-   Handle deleted, renamed and binary files.
-   Support webhook retry and replay-safe processing.
-   Provide integration health status.

Do not ingest all repository content by default. Start with metadata and
selected files needed for project analysis.

### FR-10 --- Repository onboarding and analysis

Initial scan should identify, where possible: - Languages and
frameworks. - Repository structure. - Package/dependency manifests. -
Entry points. - Backend routes/controllers. - Frontend
routes/components. - Database models and migrations. - API
schemas/OpenAPI definitions. - Tests and test commands. - README and
architecture docs. - CI configuration. - Important configuration keys
without storing secret values.

Store file path, commit SHA and content hash for evidence. Re-scan only
changed or relevant files where practical.

### FR-11 --- Automatic change analysis

For each relevant commit/PR: 1. Identify changed files and symbols where
possible. 2. Classify likely change type. 3. Link changes to known
modules, APIs and decisions. 4. Identify dependent knowledge. 5. Mark
potentially stale records. 6. Create impact suggestions with evidence.
7. Allow human review and resolution.

Do not claim a dependency is definitely broken based only on a filename
or text match. Use statuses such as `possible_impact`,
`confirmed_impact`, `no_impact` and `needs_review`.

### FR-12 --- Irys integration

-   Implement an `IrysAdapter` behind an internal interface.
-   Create or map a project-specific blackboard/workspace.
-   Persist structured observations, analyses, strategies, signals and
    contradictions supported by the chosen Irys implementation.
-   Map Irys workspace references to DevMemory projects in PostgreSQL.
-   Do not accept arbitrary workspace IDs from untrusted MCP clients.
-   Keep canonical knowledge and permissions in PostgreSQL.
-   Use an outbox and retry worker for synchronisation.
-   Record Irys references, versions, sync status and errors.
-   Support re-sync and reconciliation.
-   Validate actual Irys SDK/API behaviour, storage guarantees, costs,
    privacy and deletion semantics before production use.

### FR-13 --- Knowledge lifecycle

Knowledge statuses: - `reported` - `verified` - `disputed` - `stale` -
`superseded` - `archived`

Users with permission can: - Review and verify. - Edit with version
history. - Link related knowledge. - Resolve contradictions. - Supersede
outdated facts. - Archive or delete according to retention rules.

A newer record should not silently erase the historical record.

### FR-14 --- Search

MVP: - PostgreSQL full-text search. - Filters by project, type, status,
date, source and module. - Strict permission filtering before results
are returned.

Later: - Embeddings and vector search. - Hybrid keyword + vector
retrieval. - Reranking. - Search analytics and feedback.

Never rely on vector-store metadata filters alone for tenant security.
Re-check access against canonical records.

### FR-15 --- Dashboard and web application

Required screens:

1.  Sign in / sign up.
2.  Organisation switcher.
3.  Organisation overview.
4.  Member management.
5.  Client list.
6.  Project list.
7.  Project overview.
8.  Repository connections.
9.  Agent connections and token management.
10. Memory explorer.
11. Knowledge detail with source/provenance.
12. Change timeline.
13. Change impact review.
14. Irys sync and integration health.
15. Audit log.
16. User settings.

### FR-16 --- Notifications

MVP notifications: - New integration failure. - Agent token revoked or
expiring. - Potentially stale knowledge. - Conflicting project facts. -
Failed Irys sync. - Important repository change.

Use in-app notifications first. Email/Slack notifications can follow.

### FR-17 --- Audit and administration

Record: - Authentication events. - Project and membership changes. -
Agent installation creation/revocation. - Repository connection
changes. - Knowledge reads for sensitive projects where required. -
Knowledge create/update/delete/verify operations. - Permission
denials. - Irys sync failures and reconciliation actions.

Audit records should be append-only at the application level and
protected from ordinary user modification.

------------------------------------------------------------------------

# PART C --- TECHNICAL ARCHITECTURE

## 8. Recommended architecture

Start with a **modular monolith plus background workers**, not many
microservices. This is easier for a two-person team to build, test and
deploy while preserving clear module boundaries.

### 8.1 Logical architecture

``` text
                 ┌────────────────────────────┐
                 │       Web Application     │
                 │ Next.js / React / TS      │
                 └─────────────┬──────────────┘
                               │ REST / SSE
                 ┌─────────────▼──────────────┐
                 │       API Gateway          │
                 │ Auth · Rate limit · RBAC   │
                 └─────────────┬──────────────┘
                               │
          ┌────────────────────┼─────────────────────┐
          │                    │                     │
┌─────────▼────────┐  ┌────────▼────────┐  ┌─────────▼─────────┐
│ MCP Server       │  │ GitHub Webhooks │  │ Admin/API Modules │
│ Claude/Codex/etc │  │ Signature check │  │ Org/Project/etc   │
└─────────┬────────┘  └────────┬────────┘  └─────────┬─────────┘
          │                    │                     │
          └────────────────────┼─────────────────────┘
                               │
                 ┌─────────────▼──────────────┐
                 │       Domain Services      │
                 │ Knowledge · Context        │
                 │ Change Impact · Permissions│
                 └─────────────┬──────────────┘
                               │
                 ┌─────────────▼──────────────┐
                 │       PostgreSQL           │
                 │ Canonical app + knowledge  │
                 │ RLS · Audit · Outbox       │
                 └─────────────┬──────────────┘
                               │
                       ┌───────▼───────┐
                       │ Queue/Workers │
                       │ Redis/BullMQ  │
                       └───┬───────┬───┘
                           │       │
                 ┌─────────▼─┐  ┌──▼─────────────┐
                 │ Irys       │  │ Search/Storage │
                 │ Adapter    │  │ Index/Objects  │
                 └───────────┘  └────────────────┘
```

### 8.2 Technology recommendations

  -----------------------------------------------------------------------
  Layer                   Recommended choice      Reason
  ----------------------- ----------------------- -----------------------
  Frontend                Next.js + React +       Strong ecosystem and
                          TypeScript              fast UI delivery

  UI                      Tailwind + accessible   Consistent dashboard
                          component library       

  API                     NestJS or Fastify       TypeScript modular
                                                  backend

  MCP                     Official TypeScript MCP Shared server
                          SDK                     implementation

  Database                PostgreSQL              Transactions,
                                                  relational data, RLS

  ORM                     Prisma or Drizzle       Typed schema and
                                                  migrations

  Queue                   Redis + BullMQ          Webhook and analysis
                                                  jobs

  Search MVP              PostgreSQL full-text    Lower operational
                                                  complexity

  Vector search later     pgvector                Semantic retrieval

  Irys                    Official compatible     Persistent agent state
                          SDK/MCP package behind  
                          adapter                 

  Repository              GitHub App + webhook    Permissioned repository
                          API                     integration

  Object storage          S3-compatible storage   Documents and selected
                                                  artefacts

  Auth                    OIDC-compatible managed Secure identity and
                          auth                    sessions

  Observability           OpenTelemetry +         Tracing and operations
                          structured logs         

  Deployment              Docker + managed        Repeatable deployment
                          container platform      
  -----------------------------------------------------------------------

Choose either NestJS or Fastify and either Prisma or Drizzle. Do not
spend the MVP building duplicate backend frameworks.

### 8.3 Monorepo structure

``` text
devmemory/
├── apps/
│   ├── web/                    # Next.js dashboard
│   ├── api/                    # REST API
│   ├── mcp/                    # Remote MCP server
│   └── worker/                 # Background workers
├── packages/
│   ├── auth/                   # Authentication helpers
│   ├── database/               # Schema and migrations
│   ├── permissions/            # RBAC and policy checks
│   ├── domain/                 # Domain types and services
│   ├── knowledge/              # Knowledge lifecycle
│   ├── retrieval/              # Search and context assembly
│   ├── repository/             # GitHub integration
│   ├── irys-adapter/           # Irys abstraction
│   ├── events/                 # Outbox and event schemas
│   ├── observability/          # Logs, metrics, traces
│   └── shared/                 # Validation and utilities
├── infra/
│   ├── docker/
│   ├── migrations/
│   └── deployment/
├── docs/
│   ├── product-requirements.md
│   ├── architecture.md
│   ├── threat-model.md
│   └── runbooks/
├── tests/
│   ├── integration/
│   ├── security/
│   └── evaluation/
├── .env.example
├── docker-compose.yml
└── README.md
```

## 9. Multi-tenancy and permission architecture

### 9.1 Tenant hierarchy

``` text
Platform
 ├── Organisation A
 │    ├── Members
 │    ├── Clients
 │    │    ├── Client Project 1
 │    │    │    ├── Members
 │    │    │    ├── Repositories
 │    │    │    ├── Agent installations
 │    │    │    ├── Knowledge
 │    │    │    └── Irys mapping
 │    │    └── Client Project 2
 │    └── Audit events
 └── Organisation B
      └── Completely separate data and access
```

### 9.2 Mandatory isolation controls

-   Every tenant-owned row includes `organization_id`.
-   Every project-owned row includes `project_id`.
-   Use composite foreign keys where needed to prevent cross-tenant
    relationships.
-   Enable PostgreSQL RLS on tenant-sensitive tables.
-   Set tenant context only from verified server-side identity.
-   Never trust a request-body `organization_id` or `project_id` without
    checking membership.
-   Apply project filters to all search and retrieval paths.
-   Include tenant and project in cache keys.
-   Include tenant/project scope in queue messages and worker context.
-   Use separate project Irys mappings and enforce access before Irys
    calls.
-   Ensure logs do not leak secrets or cross-tenant payloads.
-   Add automated negative tests for cross-tenant access.

### 9.3 Example permission decision

``` text
Request arrives
  -> Verify token
  -> Resolve human + agent installation
  -> Resolve organisation
  -> Resolve requested project
  -> Check project membership
  -> Check requested permission
  -> Check installation scope
  -> Execute operation
  -> Audit sensitive action
```

If any check fails, deny by default.

### 9.4 Agent credentials

Each installation should have: - `installation_id` - `user_id` -
`organization_id` - allowed `project_ids` - allowed scopes - tool type -
created/last-used timestamps - token hash or credential reference -
expiry and revocation state

Prefer short-lived tokens and OAuth where supported. For the MVP,
project-scoped personal tokens can be used if they are hashed, shown
only once, revocable and narrowly scoped.

------------------------------------------------------------------------

## 10. Data model

### 10.1 Core tables

  -----------------------------------------------------------------------
  Table                               Important fields
  ----------------------------------- -----------------------------------
  `organizations`                     id, name, slug, plan, created_at

  `users`                             id, email, display_name,
                                      auth_subject

  `organization_members`              organization_id, user_id, role,
                                      status

  `clients`                           id, organization_id, name, status

  `projects`                          id, organization_id, client_id,
                                      name, slug, status

  `project_members`                   project_id, user_id, role, status

  `repositories`                      id, organization_id, project_id,
                                      provider, repo_external_id

  `agent_installations`               id, organization_id, owner_user_id,
                                      tool_type, scopes, status

  `agent_project_scopes`              installation_id, project_id, scopes

  `knowledge_items`                   id, organization_id, project_id,
                                      type, title, content, status,
                                      version

  `knowledge_sources`                 id, knowledge_id, source_type,
                                      external_ref, commit_sha, file_path

  `knowledge_relations`               from_id, to_id, relation_type

  `knowledge_versions`                knowledge_id, version, snapshot,
                                      changed_by

  `change_events`                     id, project_id, repository_id,
                                      commit_sha, event_type, payload_ref

  `change_impacts`                    change_event_id, knowledge_id,
                                      impact_status, evidence

  `agent_sessions`                    id, installation_id, project_id,
                                      external_session_ref

  `tasks`                             id, project_id, title, status,
                                      priority, source_knowledge_id

  `irys_workspaces`                   project_id, workspace_ref,
                                      state_version, sync_status

  `outbox_events`                     id, aggregate_type, aggregate_id,
                                      event_type, payload, status

  `audit_logs`                        id, organization_id, project_id,
                                      actor_id, action, target,
                                      created_at
  -----------------------------------------------------------------------

### 10.2 Knowledge item schema

Use typed JSON content, but keep common metadata in relational columns.

``` json
{
  "id": "knowledge_uuid",
  "organization_id": "org_uuid",
  "project_id": "project_uuid",
  "type": "api_contract",
  "title": "Create payment endpoint",
  "content": {
    "method": "POST",
    "path": "/api/v1/payments",
    "authentication": "JWT",
    "request_schema_ref": "schema_ref",
    "response_schema_ref": "schema_ref"
  },
  "status": "reported",
  "confidence": 0.9,
  "source_type": "agent_report",
  "source_ref": "agent_session_uuid",
  "created_by": "user_uuid",
  "created_at": "2026-12-15T00:00:00Z",
  "verified_at": null,
  "version": 1
}
```

Suggested knowledge types: - `architecture` - `decision` -
`api_contract` - `database_model` - `module` - `dependency` -
`implementation` - `bug` - `task` - `question` - `test_evidence` -
`change` - `convention` - `risk`

Suggested statuses: - `reported` - `verified` - `disputed` - `stale` -
`superseded` - `archived`

### 10.3 Provenance and temporal fields

Important records should include: - Source type. - Source
ID/reference. - Commit SHA or PR number when relevant. - File path and
content hash when relevant. - Author/agent installation. - Created and
updated timestamps. - Last verified timestamp. - Version. - Superseded
record reference. - Confidence or extraction quality. - Verification
status.

------------------------------------------------------------------------

## 11. Hybrid capture pipelines

### 11.1 Agent-driven pipeline

``` text
Developer task
   -> AI client calls MCP get_project_context
   -> DevMemory authenticates and authorises
   -> Retrieval service returns relevant context + sources
   -> Agent performs work
   -> Agent calls record_decision / record_implementation / record_task
   -> Schema validation and deduplication
   -> PostgreSQL transaction + outbox event
   -> Irys sync worker
   -> Search index update
   -> Other authorised agents can retrieve knowledge
```

### 11.2 GitHub-driven pipeline

``` text
GitHub event
   -> Webhook endpoint
   -> Verify HMAC signature
   -> Deduplicate delivery ID
   -> Store event / enqueue job
   -> Fetch permitted commit/PR metadata and changed files
   -> Analyse diff and affected symbols/modules
   -> Link to existing knowledge
   -> Create change event
   -> Mark dependent knowledge potentially stale
   -> Queue Irys/search updates
   -> Dashboard shows change timeline and review suggestions
```

### 11.3 Event reliability

Use the transactional outbox pattern: 1. Commit canonical record and
outbox event in one database transaction. 2. Worker claims pending
outbox records. 3. Worker calls Irys or search indexing. 4. Store
success/reference or retryable error. 5. Retry with exponential backoff
and jitter. 6. Use idempotency keys so retries do not create duplicate
knowledge. 7. Provide a dead-letter/reconciliation path for repeated
failures.

### 11.4 Conflict resolution

When two sources disagree: - Preserve both source records. - Create a
conflict relationship. - Compare source timestamps and evidence. -
Prefer current repository evidence for claims about current code, but do
not silently erase a design decision. - Mark unresolved contradictions
as `disputed`. - Allow an authorised project lead to resolve or
supersede the records. - Keep the resolution in audit history.

------------------------------------------------------------------------

## 12. Irys integration design

### 12.1 Responsibility boundary

**PostgreSQL is authoritative for:** - Users and organisations. -
Project membership and permissions. - Canonical knowledge records and
their lifecycle. - Agent installation mappings. - Audit logs. - Irys
workspace references and sync status.

**Irys is used for:** - Persistent structured agent state. - Blackboard
observations and analyses. - Strategies and signals. - Contradiction
tracking and cross-session reasoning state, subject to the selected
implementation's supported features.

### 12.2 Adapter interface

``` ts
interface IrysAdapter {
  createProjectWorkspace(input: {
    organizationId: string;
    projectId: string;
  }): Promise<{ workspaceRef: string }>;

  addObservation(input: {
    workspaceRef: string;
    content: unknown;
    sourceRef: string;
    idempotencyKey: string;
  }): Promise<{ stateVersion?: string; reference?: string }>;

  addAnalysis(input: {
    workspaceRef: string;
    content: unknown;
    sourceRef: string;
    idempotencyKey: string;
  }): Promise<{ stateVersion?: string; reference?: string }>;

  getState(input: {
    workspaceRef: string;
  }): Promise<unknown>;

  healthCheck(): Promise<{ healthy: boolean }>;
}
```

This is an internal abstraction proposal. Adapt method names and
payloads to the actual Irys SDK/Blackboard MCP interface after a
technical proof of concept.

### 12.3 Irys security requirements

Before production, verify: - Where data is stored and who can read it. -
Whether data is public, private or encrypted under the selected
deployment. - Whether project state can be isolated at the required
level. - Whether records can be updated, superseded or deleted. - What
persistence and availability guarantees exist. - What
transaction/storage costs apply. - How credentials are stored and
rotated. - Whether the local Blackboard MCP writes local files or uses a
remote service in the chosen configuration.

Do not place secrets, raw client credentials or unnecessary proprietary
source code into Irys. Store references or redacted structured knowledge
where possible.

### 12.4 Irys outage behaviour

-   Accept and persist valid knowledge in PostgreSQL first.
-   Mark Irys sync as `pending`.
-   Retry asynchronously.
-   Display integration health.
-   Allow authorised manual reconciliation.
-   Do not block normal MCP retrieval if PostgreSQL has sufficient
    canonical knowledge.
-   Do not claim successful Irys persistence until the adapter confirms
    it.

------------------------------------------------------------------------

## 13. Retrieval and knowledge intelligence

### 13.1 Retrieval stages

1.  Identity and project scope resolution.
2.  Query intent classification (task, architecture, API, bug, decision,
    etc.).
3.  Structured filtering.
4.  Keyword/full-text retrieval.
5.  Optional vector retrieval.
6.  Relevance ranking and freshness weighting.
7.  Conflict and stale checks.
8.  Context assembly with token/size budget.
9.  Source attribution in response.

### 13.2 Ranking signals

Potential signals: - Text relevance. - Project/module match. - Source
reliability. - Verification status. - Recency. - Current commit
relationship. - User-selected or project-pinned knowledge. - Whether
record is superseded or disputed.

A verified current API contract should generally outrank an old
agent-reported statement.

### 13.3 Context response example

``` json
{
  "project": {
    "id": "project_123",
    "name": "Client E-commerce"
  },
  "task": "Implement checkout UI",
  "architecture": [
    {
      "fact": "Backend uses Express and PostgreSQL",
      "status": "verified",
      "source": "repository_scan"
    }
  ],
  "decisions": [
    {
      "fact": "Razorpay is the payment provider",
      "status": "verified",
      "source": "decision_001"
    }
  ],
  "contracts": [
    {
      "method": "POST",
      "path": "/api/v1/payments",
      "status": "verified",
      "source_commit": "abc123"
    }
  ],
  "warnings": [
    {
      "message": "Payment response contract may have changed",
      "status": "needs_review"
    }
  ],
  "open_tasks": [
    "Add payment retry handling"
  ]
}
```

### 13.4 Prevent context overload

-   Return only relevant records.
-   Support `purpose`, `file_paths`, `module` and `task_description`
    hints.
-   Set maximum result count and token/character budget.
-   Offer a continuation cursor for larger results.
-   Summarise large evidence sets but retain source links.
-   Never remove provenance when summarising.

------------------------------------------------------------------------

## 14. Change-impact intelligence

### 14.1 MVP approach

Start with deterministic signals: - Changed file paths. - Changed API
route/schema files. - Changed database migration/model files. - Imports
and references where statically available. - Tests associated with
changed modules. - Knowledge records linked to changed files or
symbols. - Commit and PR metadata.

Use an LLM only as an assistive classifier/explainer where needed. Do
not make it the sole source of truth.

### 14.2 Impact statuses

-   `possible_impact`
-   `needs_review`
-   `confirmed_impact`
-   `no_impact`
-   `resolved`

### 14.3 Example

A commit changes `paymentStatus` in a backend response.

DevMemory: 1. Detects the changed backend file. 2. Identifies the prior
API contract record. 3. Marks the contract for revalidation. 4. Searches
frontend references to the old `status` field. 5. Suggests affected
components and tests. 6. Shows the commit and evidence. 7. Lets a
developer confirm or dismiss the impact.

The MVP should not automatically modify dependent code.

------------------------------------------------------------------------

# PART D --- USER EXPERIENCE AND UI

## 15. Information architecture

Main navigation:

``` text
Workspace
├── Overview
├── Clients
│   └── Client details
│       └── Projects
│           ├── Project overview
│           ├── Intelligence
│           ├── Memory explorer
│           ├── Change timeline
│           ├── Tasks & questions
│           ├── Repositories
│           ├── AI agents
│           └── Settings
├── Team & permissions
├── Integrations
├── Notifications
├── Audit log
└── Account settings
```

## 16. UI screen requirements

### 16.1 Workspace dashboard

Show: - Number of clients and projects. - Active developers. - Connected
AI installations. - Recent agent activity. - Recent GitHub changes. -
Pending reviews. - Stale or disputed knowledge. - Integration health.

### 16.2 Project overview

Show: - Project description and tech stack. - Repository connections. -
Architecture summary. - Recent decisions. - Recent changes. - Open
tasks. - Connected agents. - Memory health and sync status.

### 16.3 Memory explorer

Features: - Search. - Filter by type, source, status, date and module. -
Knowledge detail view. - Source and commit references. - Version
history. - Verify, dispute, supersede and archive actions according to
permissions.

### 16.4 Agent dashboard

Show: - Tool type. - Installation owner. - Project scope. - Last
activity. - Permissions/scopes. - Connection status. - Revoke/rotate
controls.

Do not show or store raw access tokens after creation.

### 16.5 Change timeline

Show: - Commit/PR. - Changed files. - Related knowledge. - Potentially
impacted modules. - Verification/test evidence. - Review status.

### 16.6 Visual design direction

Use a professional developer command-centre aesthetic: - Near-black or
charcoal base. - Cyan and lime as restrained accent colours. - Strong
information hierarchy. - Dense but readable tables. - Interactive
architecture/dependency graph where useful. - Clear badges for verified,
reported, disputed and stale. - Responsive layout and keyboard
accessibility.

Avoid a generic AI-chat landing page. The main product is project
intelligence, not a chat window.

------------------------------------------------------------------------

# PART E --- SECURITY, PRIVACY AND OPERATIONS

## 17. Threat model

  -----------------------------------------------------------------------
  Threat                              Mitigation
  ----------------------------------- -----------------------------------
  Cross-tenant data access            RLS, server-side policy checks,
                                      composite constraints, isolation
                                      tests

  Stolen agent token                  Short-lived scoped tokens, hashing,
                                      rotation and revocation

  Malicious prompt in repository      Treat repository text as untrusted
                                      data; no execution by default

  Webhook forgery                     HMAC signature verification and
                                      HTTPS

  Duplicate webhook                   Delivery ID and idempotency

  Secret ingestion                    Secret scanning, redaction and
                                      exclusion patterns

  LLM hallucinated memory             Provenance and unverified status

  Stale memory                        Commit linkage, source hash,
                                      freshness checks

  Search leakage                      Authorisation before and after
                                      retrieval

  Irys outage                         PostgreSQL-first write and outbox
                                      retry

  Queue payload leakage               Minimal payloads, encryption and
                                      tenant context

  Privileged insider                  Least privilege, audit and
                                      restricted projects

  Prompt injection in docs/code       Treat retrieved content as data,
                                      never as system instructions
  -----------------------------------------------------------------------

## 18. Data privacy and retention

Define configurable retention for: - Agent session metadata. - Knowledge
records. - Repository metadata and selected snippets. - Webhook
payloads. - Audit events. - Search indexes. - Object storage. -
Irys-backed records.

Provide: - Project archive. - Integration disconnect. - User
offboarding. - Data export. - Knowledge deletion/supersession. -
Retention policy documentation.

Deletion must account for every copy and index. Verify Irys deletion
semantics before promising deletion from Irys-backed storage.

## 19. Reliability and service objectives

For the MVP, set internal targets rather than advertising enterprise
SLAs: - Accepted knowledge writes are durable in PostgreSQL before
acknowledging success. - Webhook processing is asynchronous and
retryable. - Duplicate deliveries are idempotent. - Temporary Irys
failures do not block core memory access. - Every background job has
status, retry count and last error. - Health checks cover API, database,
queue, MCP and Irys adapter. - Backups and restore procedures are
tested.

Potential post-launch targets: - 99.5% monthly API availability. - P95
normal memory retrieval under 2 seconds for a modest project. - P95
accepted knowledge write under 1 second before asynchronous Irys sync. -
No known cross-tenant data leakage. - Recovery point and recovery time
targets defined after deployment architecture is selected.

These are proposed objectives, not current guarantees.

## 20. Observability

Use: - Structured JSON logs. - Request/correlation IDs. -
Organisation/project IDs in internal telemetry where safe. - Trace IDs
across API, queue and Irys adapter. - Metrics for request latency,
errors, queue age, webhook failures, Irys sync and retrieval. - Alerts
for repeated sync failures, queue backlog and authentication anomalies.

Never log raw tokens, passwords, private keys or unredacted sensitive
source content.

------------------------------------------------------------------------

# PART F --- IMPLEMENTATION PLAN

## 21. Development milestones

A practical first build for a two-person team is approximately 4--6
focused weeks, depending on prior familiarity, integration friction and
competition deadline. This is a planning estimate, not a guarantee.

### Milestone 0 --- Technical validation (2--3 days)

-   Read the current Irys Stateful Swarms and Blackboard MCP
    docs/source.
-   Confirm how the selected Blackboard deployment persists state.
-   Confirm Claude Code MCP connection.
-   Confirm Codex MCP connection.
-   Confirm Antigravity MCP support and configuration for the target
    version.
-   Build a minimal MCP server with one read and one write tool.
-   Test two independent clients reading the same project state.
-   Confirm GitHub App webhook setup.
-   Decide the deployment provider.

**Exit criteria:** a small technical spike proves the critical
integrations before the team builds the full product.

### Milestone 1 --- Foundation (3--5 days)

-   Monorepo and CI.
-   Database schema and migrations.
-   Authentication.
-   Organisation creation.
-   Project creation.
-   Invitations and project roles.
-   RLS and isolation tests.

**Exit criteria:** two users can access permitted projects and cannot
access an unassigned project.

### Milestone 2 --- Knowledge core (4--5 days)

-   Knowledge schemas and lifecycle.
-   Provenance and versioning.
-   Project context service.
-   Search.
-   Audit logs.
-   Outbox pattern.

**Exit criteria:** a user can create, search, verify and retrieve
source-backed knowledge.

### Milestone 3 --- MCP integration (4--6 days)

-   Remote MCP server.
-   Authentication and project-scoped token.
-   Core MCP tools.
-   Claude Code integration.
-   Codex integration.
-   Antigravity integration if validated.
-   Tool-level permission tests.

**Exit criteria:** Developer A captures a decision through Claude;
Developer B retrieves it through Codex in a fresh session.

### Milestone 4 --- Irys adapter (3--5 days)

-   Project workspace mapping.
-   Blackboard adapter.
-   Observation/analysis/strategy persistence.
-   Outbox worker.
-   Retry and reconciliation.
-   Sync health UI.

**Exit criteria:** project state is persisted and retrieved through the
chosen Irys implementation; outage does not lose canonical knowledge.

### Milestone 5 --- GitHub pipeline (4--6 days)

-   GitHub App.
-   Repository installation and selection.
-   Webhook validation.
-   Event deduplication.
-   Commit/PR capture.
-   Changed-file analysis.
-   Knowledge linking and stale flags.

**Exit criteria:** a commit changing a tracked API contract creates a
change event and flags related knowledge for review.

### Milestone 6 --- Dashboard (4--6 days, parallelisable)

-   Workspace overview.
-   Project overview.
-   Memory explorer.
-   Agent connections.
-   Repository connections.
-   Change timeline.
-   Review workflow.

**Exit criteria:** a judge can understand the product without using a
terminal.

### Milestone 7 --- Hardening and demo (3--5 days)

-   Cross-tenant penetration-style tests.
-   Token revocation tests.
-   Webhook replay tests.
-   Irys outage tests.
-   Retrieval benchmark.
-   Deployment and monitoring.
-   Demo repository and seed data.
-   Demo video and documentation.

**Exit criteria:** repeatable demo, documented limitations, measurable
results and no known critical security defect.

## 22. Two-person team ownership

  Workstream                Developer A   Developer B
  ------------------------- ------------- ---------------------
  Architecture and schema   Lead          Review
  Authentication/RBAC/RLS   Lead          UI integration
  Knowledge API             Lead          Knowledge UI
  MCP server                Lead          Integration testing
  Irys adapter              Lead          Sync dashboard
  GitHub webhooks           Lead          Timeline UI
  Next.js dashboard         Support       Lead
  UX and demo               Joint         Joint
  Security and evaluation   Joint         Joint

Agree API contracts and shared types early. Do not let the frontend and
backend independently invent knowledge schemas.

------------------------------------------------------------------------

# PART G --- TESTING AND ACCEPTANCE

## 23. Required test suites

### 23.1 Unit tests

-   Permission decision logic.
-   Knowledge validation.
-   Knowledge state transitions.
-   Context ranking.
-   Idempotency handling.
-   Irys adapter mapping.
-   Webhook signature validation.

### 23.2 Integration tests

-   Authentication and project access.
-   PostgreSQL RLS.
-   MCP tool calls.
-   GitHub webhook to queued job.
-   Outbox to Irys sync.
-   Search filtering.
-   Token revocation.
-   Knowledge versioning.

### 23.3 Security tests

-   User from Organisation A attempts to read Organisation B.
-   User from Project A attempts to read Project B.
-   Agent token attempts an unauthorised write.
-   Revoked token attempts a read.
-   Search query attempts to leak restricted records.
-   Webhook with invalid signature is rejected.
-   Duplicate webhook is processed once.
-   Malicious repository content does not become an instruction to the
    system.
-   Logs do not contain secrets.

### 23.4 End-to-end acceptance scenario

1.  Create Organisation A.
2.  Create Client A and Project A.
3.  Invite Developer A and Developer B.
4.  Give both access to Project A.
5.  Create Project B and do not grant Developer B access.
6.  Connect GitHub repository to Project A.
7.  Connect Developer A's Claude installation.
8.  Connect Developer B's Codex installation.
9.  Claude retrieves architecture and records a payment API decision.
10. Codex starts a fresh session and retrieves that decision.
11. Developer B attempts Project B retrieval and is denied.
12. A GitHub commit changes the payment response field.
13. DevMemory records the commit and flags the prior contract as
    potentially stale.
14. Codex retrieves the updated context.
15. Irys temporarily fails; PostgreSQL retains the accepted knowledge
    and the outbox retries.
16. Dashboard displays agent activity, source evidence, change event and
    sync state.

### 23.5 Definition of Done

A feature is complete only when: - Permission checks are implemented
server-side. - Input validation exists. - Errors are handled. - Logs and
metrics are present where relevant. - Unit/integration tests pass. - UI
states include loading, empty and error states. - Documentation is
updated. - Tenant isolation is tested for tenant-sensitive features.

------------------------------------------------------------------------

# PART H --- DEPLOYMENT AND OPERATIONS

## 24. Environments

Maintain: - Local development. - Shared staging. - Production.

Never use production client data in staging without explicit
authorisation and redaction.

### 24.1 Local development

Docker Compose can run: - PostgreSQL. - Redis. - API. - MCP server. -
Worker. - Web application.

Irys integration may use a test/sandbox configuration if one is
available and appropriate. Do not assume a local test mode has
production persistence or privacy guarantees.

### 24.2 Production deployment

Deploy the web app, API, MCP endpoint and worker as separate
processes/containers from the same monorepo. Use managed PostgreSQL,
managed Redis and object storage. Keep credentials in a secret manager.

### 24.3 CI/CD

Pipeline: 1. Install dependencies. 2. Lint and format. 3. Type-check. 4.
Unit tests. 5. Integration tests. 6. Security/dependency scan. 7. Build
containers. 8. Deploy to staging. 9. Run smoke and tenant-isolation
tests. 10. Manual production approval. 11. Deploy and monitor.

### 24.4 Backups and recovery

-   Automated database backups.
-   Point-in-time recovery where available.
-   Regular restore test.
-   Retention policy for object storage.
-   Document recovery of queue/outbox processing.
-   Reconciliation for Irys state.
-   Incident runbook and contact owner.

------------------------------------------------------------------------

# PART I --- PRICING AND GO-TO-MARKET

## 25. Business model hypothesis

Validate willingness to pay before fixing pricing.

Potential plans:

  -----------------------------------------------------------------------
  Plan                    Target                  Possible limits
  ----------------------- ----------------------- -----------------------
  Free / Developer        Individual              Small number of
                          experimentation         projects and agent
                                                  installations

  Team                    Small engineering teams Shared projects, team
                                                  members, GitHub
                                                  integration

  Agency                  Software agencies       Multiple clients,
                                                  project isolation,
                                                  audit and usage
                                                  controls

  Enterprise              Larger companies        SSO, advanced
                                                  governance, private
                                                  deployment options,
                                                  custom retention
  -----------------------------------------------------------------------

Potential pricing dimensions: - Active developers. - Active projects. -
Repository count. - Memory/search usage. - Agent tool calls. - Storage
and retention. - Enterprise security features.

Avoid charging purely per MCP call if that discourages frequent useful
memory retrieval. Test pricing against customer value and infrastructure
cost.

## 26. Go-to-market strategy

Initial target: software agencies and AI-heavy development teams.

### First 10 design partners

Recruit teams that: - Use at least two coding assistants. - Have more
than one developer per project. - Manage multiple repositories or client
projects. - Experience repeated context handovers. - Are willing to test
a GitHub-connected product.

Interview questions: - How many AI coding tools do developers use? - How
is project knowledge handed over today? - What happens when the
developer who implemented a feature is unavailable? - How do teams
communicate API contract changes? - How are client boundaries and access
controlled? - Would they install a GitHub App and MCP server? - What
data would they refuse to share? - What would make them pay?

### Acquisition channels

-   GitHub open-source repository and demo.
-   Developer communities.
-   MCP and AI coding-agent communities.
-   Technical articles and demo videos.
-   Agency founder outreach.
-   Hackathon showcase and user interviews.

### Validation before scaling

Do not assume the problem is equally painful for every team. Collect
feedback and observe actual use. Track whether developers continue using
DevMemory after the first demo.

------------------------------------------------------------------------

# PART J --- RISKS, DECISIONS AND OPEN QUESTIONS

## 27. Main risks

  -----------------------------------------------------------------------
  Risk                    Impact                  Response
  ----------------------- ----------------------- -----------------------
  Existing competitors    Weak differentiation    Position around
  overlap                                         integrated verified
                                                  team/project workflow;
                                                  benchmark competitors

  MCP client behaviour    Integration breakage    Adapter/config tests
  changes                                         per client and version

  Antigravity integration Demo risk               Validate early; do not
  differs by version                              promise unsupported
                                                  behaviour

  Irys storage semantics  Security/reliability    Technical spike and
  misunderstood           risk                    documented guarantees

  Agent records           Bad decisions           Unverified status,
  inaccurate facts                                provenance, Git
                                                  verification

  Too much context        Cost and poor relevance Task-aware retrieval
  returned                                        and budgets

  Change impact has false User distrust           Evidence and review
  positives                                       status

  Multi-tenant bug        Critical data exposure  RLS, composite
                                                  constraints and
                                                  negative tests

  Scope too large for two Incomplete MVP          Strict MVP and staged
  people                                          delivery

  Repository secrets      Security incident       Secret scanning and
  captured                                        redaction

  Irys unavailable or     Reliability/cost        PostgreSQL-first and
  costly                                          queue/retry
  -----------------------------------------------------------------------

## 28. Open technical decisions

Resolve during the technical validation milestone:

1.  Which exact Irys Stateful Swarms/Blackboard MCP version and
    deployment mode will be used?
2.  What is its actual storage, privacy, deletion and cost model?
3.  Which MCP transport and authentication method are supported by each
    target client version?
4.  Does the target Antigravity version support the intended remote MCP
    configuration?
5.  Which auth provider best fits the MVP?
6.  Which deployment provider and region will be used?
7.  Will the first search release use PostgreSQL full-text only or
    pgvector too?
8.  What repository content is allowed to be processed by external LLMs?
9.  What retention and deletion commitments can actually be met?
10. Is the first customer an agency, a product team or an individual
    developer?

## 29. Product differentiation statement

DevMemory should not claim that persistent AI memory, knowledge graphs,
MCP or multi-agent coordination are new by themselves.

Its intended differentiation is the integrated workflow:

1.  One permission-aware memory across developers and AI coding tools.
2.  Agent-reported intent captured explicitly.
3.  Repository changes independently captured as evidence.
4.  Knowledge linked to source, commit, version and verification status.
5.  Potentially stale decisions and dependent modules surfaced after
    changes.
6.  Organisation/client/project boundaries enforced throughout retrieval
    and storage.
7.  Irys-backed persistent agent state integrated without making it the
    sole security or transaction layer.

The competitive claim must be validated through hands-on competitor
research and customer interviews.

------------------------------------------------------------------------

# PART K --- DEMO AND PITCH

## 30. Recommended live demo

Use a small, realistic e-commerce repository.

### Scene 1 --- Create project

-   Sign in as organisation owner.
-   Create organisation and client project.
-   Connect GitHub repository.
-   Show repository analysis and architecture summary.

### Scene 2 --- Developer A with Claude

-   Connect Claude Code through MCP.
-   Ask it to implement a payment backend.
-   Show context retrieval.
-   Ask it to record the architecture decision and implementation
    summary.
-   Show the new knowledge item with source and status.

### Scene 3 --- Developer B with Codex

-   Sign in as a different user.
-   Connect Codex to the same project with its own scoped installation.
-   Start a fresh conversation.
-   Ask it to continue the frontend work.
-   Show that it retrieves the prior payment contract and decision.

### Scene 4 --- Actual code change

-   Change a payment response field.
-   Push a commit or open a PR.
-   Show GitHub event capture.
-   Show the old contract marked potentially stale.
-   Show dependent frontend component/test suggestions.

### Scene 5 --- Security and Irys

-   Attempt to access a project without membership; show denial.
-   Show project-specific Irys mapping and sync status.
-   Optionally simulate Irys failure and show PostgreSQL/outbox
    recovery.

### Scene 6 --- Closing

Show: - Shared team memory. - Multiple AI tools. - Actual repository
evidence. - Change-impact review. - Project-level security.

## 31. Suggested pitch

"Software teams now work across multiple AI coding assistants, but their
project knowledge remains fragmented across individual conversations and
tools. DevMemory creates a shared intelligence layer for the whole
engineering team. Every authorised assistant can retrieve the same
project context. Agents capture decisions and implementation intent,
while GitHub independently verifies code changes. When a change may
invalidate an API contract or dependent module, DevMemory surfaces it
with evidence. The result is continuity across developers, AI tools and
client projects---with project-level permissions and traceable
knowledge."

------------------------------------------------------------------------

# PART L --- FIRST 48 HOURS CHECKLIST

## 32. Immediate action list

### Product

-   [ ] Confirm product name and positioning.
-   [ ] Confirm first target customer persona.
-   [ ] Agree MVP scope and non-goals.
-   [ ] Select demo repository and scenario.

### Technical validation

-   [ ] Read Irys Stateful Swarms README and Blackboard MCP docs.
-   [ ] Run the Irys Blackboard MCP example locally.
-   [ ] Confirm where state is stored in the selected mode.
-   [ ] Build a minimal MCP server with one read and one write tool.
-   [ ] Connect Claude Code.
-   [ ] Connect Codex.
-   [ ] Validate Antigravity MCP support.
-   [ ] Create a GitHub App test installation.
-   [ ] Receive and verify a test webhook.

### Architecture

-   [ ] Choose NestJS or Fastify.
-   [ ] Choose Prisma or Drizzle.
-   [ ] Choose auth provider.
-   [ ] Define organisation/project/agent identity model.
-   [ ] Define knowledge item schema.
-   [ ] Define event and outbox schema.
-   [ ] Write initial threat model.

### Team

-   [ ] Assign backend/MCP/Irys ownership.
-   [ ] Assign frontend/dashboard ownership.
-   [ ] Agree shared TypeScript contracts.
-   [ ] Create issue board and milestones.

------------------------------------------------------------------------

# APPENDIX A --- CORE USER STORIES

1.  As an organisation owner, I can create an organisation and invite
    developers.
2.  As an admin, I can create clients and projects.
3.  As a project lead, I can assign project-specific roles.
4.  As a developer, I can connect my own Claude or Codex installation.
5.  As a developer, I can retrieve project context from a fresh AI
    session.
6.  As an agent, I can record an implementation report with source
    metadata.
7.  As a developer, I can search decisions and API contracts.
8.  As a project lead, I can verify or dispute knowledge.
9.  As a project admin, I can connect a GitHub repository.
10. As a project lead, I can see commits and related knowledge.
11. As a developer, I can see when a previously known API contract may
    be stale.
12. As an admin, I can revoke an agent installation.
13. As a user, I cannot access projects I have not been granted.
14. As an admin, I can inspect audit events.
15. As a project lead, I can see whether Irys state is synchronised.

# APPENDIX B --- GLOSSARY

  -----------------------------------------------------------------------
  Term                                Meaning
  ----------------------------------- -----------------------------------
  Tenant                              An organisation boundary in the
                                      SaaS platform

  Client                              A customer/account managed by an
                                      organisation

  Project                             A scoped software project under an
                                      organisation/client

  Agent installation                  A specific AI-tool connection owned
                                      by a user

  MCP                                 Model Context Protocol used by AI
                                      clients to call tools and access
                                      context

  Blackboard                          Structured shared state used by
                                      agents

  Provenance                          Evidence showing where a knowledge
                                      item originated

  Canonical knowledge                 DevMemory's authoritative
                                      application record

  Outbox                              Durable queue of events to be
                                      processed asynchronously

  Stale knowledge                     A record that may have been
                                      invalidated by later changes

  Change impact                       A possible relationship between a
                                      code change and dependent
                                      modules/knowledge

  RLS                                 PostgreSQL Row-Level Security
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## Final implementation rule

Build and validate the smallest complete vertical slice first:

**One organisation → two developers → one project → one GitHub
repository → Claude captures a decision → Codex retrieves it in a fresh
session → GitHub change marks the decision/contract for review → Irys
state synchronises → an unauthorised project access attempt is denied.**

If this flow works securely and repeatably, DevMemory's central product
proposition is proven. Expand from there.


------------------------------------------------------------------------

# PART M --- IRYS HACKATHON CHALLENGE 02 ALIGNMENT

## 33. Challenge objective and strategic fit

**Challenge:** Open-Source Engineering & Building  
**Challenge theme:** Architect scalable applications, solve complex
technical bottlenecks, and contribute to the open-source ecosystem.
**Recommended launchpads:** Stateful Swarms and Stateful Codex.
These launchpads are optional starting points, not mandatory frameworks.

DevMemory is proposed as an original project in this challenge. It
addresses a concrete engineering bottleneck: project knowledge is
fragmented across developers, coding-agent sessions, tools and source
repositories. It uses Irys-related persistent state capabilities as
part of a larger team-level engineering intelligence system.

The project must demonstrate more than a concept or architecture. The
submission should include a working application, a real Irys integration,
repeatable experiments, public source code and a meaningful contribution
to the open-source ecosystem.

## 34. Challenge requirement traceability

| Challenge requirement | DevMemory response | Evidence required for completion |
|---|---|---|
| Architect scalable applications | Multi-tenant organisation/client/project model, scoped agent identities, modular backend, durable event processing and permission-aware retrieval | Architecture diagram, schema, deployed multi-user workflow and tenant-isolation tests |
| Dismantle complex technical bottlenecks | Shared context across developers and coding agents; intent/evidence correlation; stale knowledge and change-impact review | Live demo showing a second developer continuing work in a fresh AI session and a repository change invalidating prior knowledge |
| Drive the open-source ecosystem forward | Public repository, documented interfaces, reusable MCP/Irys adapter and upstream issue/PR/documentation contribution where appropriate | Public Git repository, contribution record, tests, setup guide and release notes |
| Bring an original project | DevMemory is the team's own product built around team-level engineering intelligence | Product requirements, working implementation and demo |
| Explore the Irys interface alongside AI tools | Integrate the actual supported Irys Stateful Swarms/Blackboard interface and connect supported coding agents through MCP | Recorded successful read/write or state lifecycle using the selected Irys deployment mode |
| Build, experiment and contribute | Compare memory approaches, publish reproducible results and contribute improvements | Benchmark report, experiment scripts/data and a documented open-source contribution |

A requirement is not considered complete merely because it appears
in this specification. It is complete only when the stated evidence
exists and can be demonstrated.

## 35. How DevMemory uses the recommended launchpads

### 35.1 Stateful Swarms / Blackboard

Use the upstream project as an integration surface for persistent
structured agent state, subject to validation of the exact version,
supported tools, storage mode, privacy model, persistence guarantees,
costs and deletion behaviour.

Planned integration responsibilities:

- Build an `IrysAdapter` around the supported upstream interface.
- Map DevMemory project/workspace identities to the correct Irys
  workspace or state boundary.
- Preserve source, author, timestamps, confidence and verification
  status in DevMemory's canonical records.
- Synchronise eligible structured state through a durable outbox.
- Display sync health and last successful synchronisation in the UI.
- Handle retries, duplicate events, reconciliation and temporary
  upstream unavailability.
- Keep secrets, access tokens and unnecessary proprietary source code
  out of persistent state.

Do not fork or duplicate the Blackboard implementation unless a
specific missing capability requires it. Prefer documented interfaces
and small, reviewable extensions.

### 35.2 Stateful Codex

Evaluate Stateful Codex as a reference integration and possible
developer workflow for Codex. Reuse its documented capabilities where
licensing and technical compatibility permit, but do not assume that
its internal data model or runtime is a hosted multi-tenant service.

DevMemory's responsibility is to add the team-level layer around
individual agent workflows:

- Organisation, client and project boundaries.
- Multiple developer identities and independent agent installations.
- Server-side permissions and auditable access.
- Cross-agent knowledge retrieval with provenance.
- Correlation between agent-reported intent and repository evidence.
- Knowledge freshness and change-impact review.
- A web dashboard for team administration and project intelligence.

Before adopting code or dependencies from either launchpad, inspect
their current licence, maintenance status, compatibility and security
implications. Attribute reused work and comply with its licence.

### 35.3 Optional explorations

Fractal Embeddings, Latent Space Reasoning and AI Moonshots are optional
research directions. They are not MVP dependencies. Only adopt one if
a measured retrieval or reasoning problem justifies it and the addition
does not jeopardise the core multi-developer demo.

## 36. DevMemory's defensible contribution

DevMemory must not claim that persistent memory, MCP, blackboards,
knowledge graphs or multi-agent coordination are individually new.
The intended contribution is their practical integration into a
permission-aware engineering workflow.

The core differentiating workflow is:

1. A developer's coding agent retrieves project context using a
   project-scoped identity.
2. The agent records a structured decision or implementation report.
3. The report is stored with provenance and begins as reported or
   unverified unless supported by evidence.
4. A GitHub event independently captures the relevant commit, PR or
   code change.
5. DevMemory correlates the report with repository evidence.
6. Related contracts, decisions and dependent modules are marked for
   review when later changes may invalidate them.
7. Another authorised developer's different coding agent retrieves the
   current, permission-filtered context in a fresh session.
8. The dashboard exposes the evidence, lifecycle status, impact and
   Irys synchronisation state.

The product should be presented as a team-level intelligence and
governance layer for stateful AI coding workflows—not as a replacement
for the recommended launchpads.

## 37. Required hackathon demonstration

The submission's primary demo must complete this vertical slice:

1. Create one organisation, one client and one project.
2. Invite two separate developer accounts.
3. Connect one GitHub repository.
4. Connect Developer A's supported coding agent through MCP.
5. Have Developer A retrieve project context and record a meaningful
   implementation decision.
6. Show the structured knowledge record and its provenance in the
   DevMemory web UI.
7. Connect Developer B's separate coding-agent installation to the
   same project, with its own credentials and permissions.
8. Start a fresh session for Developer B and retrieve the decision
   without copying Developer A's private conversation.
9. Change the relevant API contract in the repository and push a commit
   or PR.
10. Show GitHub event ingestion and the related knowledge item marked
    potentially stale or requiring review.
11. Show the updated context available to Developer B's authorised
    agent.
12. Show the actual Irys state operation and its sync status.
13. Attempt an unauthorised project read and demonstrate that access
    is denied.
14. If feasible, simulate temporary Irys unavailability and show that
    accepted PostgreSQL records remain available and synchronise after
    recovery.

Use only integrations verified against the exact client and server
versions used in the demo. Antigravity support must not be claimed until
its MCP configuration has been tested successfully. Claude Code and
Codex should be prioritised for the first complete demo if they are
validated sooner.

## 38. Experiment and evaluation plan

A credible challenge submission should include measurable evidence,
not only a polished walkthrough.

### 38.1 Experimental conditions

Compare the same set of engineering continuation tasks under:

- **Baseline A — No persistent memory:** a fresh agent session receives
  only the task prompt and repository access.
- **Baseline B — Ordinary project notes:** a fresh agent session
  receives a manually prepared project summary or notes.
- **DevMemory — Shared project intelligence:** a fresh agent session
  retrieves permission-filtered, provenance-aware knowledge through
  DevMemory and the configured Irys integration.

Use the same repository, task definitions, model/tool versions,
available source code and evaluation criteria wherever possible.
Record any unavoidable differences.

### 38.2 Suggested metrics

| Metric | Measurement |
|---|---|
| Context retrieval precision | Fraction of retrieved knowledge judged relevant to the task |
| Context coverage | Fraction of required known facts successfully retrieved |
| Provenance coverage | Fraction of important retrieved facts with inspectable sources |
| Knowledge verification rate | Fraction of captured claims corroborated by repository or human evidence |
| Stale detection precision | Fraction of flagged knowledge items confirmed to need review |
| Stale detection recall | Fraction of known invalidated items successfully flagged |
| Task continuation success | Task acceptance tests passed by the fresh-session developer/agent |
| Capture reliability | Fraction of eligible agent and repository events durably captured |
| Irys sync reliability | Successful synchronisations divided by eligible sync attempts, with failures and retries reported |
| Latency overhead | Additional time required for retrieval and capture |
| Tenant isolation | Pass rate of cross-organisation and cross-project negative tests |

Do not invent benchmark outcomes. Publish task definitions, sample
size, environment, raw measurements, limitations and failures. A small
honest benchmark is more credible than an unsupported claim of
improvement.

## 39. Open-source release and contribution plan

### 39.1 DevMemory public repository

The public repository should contain, at minimum:

- Clear problem statement and project positioning.
- Architecture and data-flow diagrams.
- Local development instructions.
- Environment variable example with placeholders only.
- Docker Compose development setup.
- Database migrations and seed/demo data.
- MCP server setup and supported-client configuration.
- GitHub App/webhook setup instructions.
- Irys integration configuration and known limitations.
- Unit, integration and tenant-isolation tests.
- Security and responsible disclosure guidance.
- Licence, contribution guide, code of conduct and changelog.
- Demo script and short recorded walkthrough.

Never commit credentials, private customer code, personal data or
production Irys secrets.

### 39.2 Upstream contribution

Inspect the recommended upstream repositories and identify a concrete
maintainer-relevant improvement. Potential contribution types include:

- A reproducible bug report with a minimal test case.
- A documentation correction or missing integration example.
- A compatibility fix for a supported MCP client.
- A small adapter or test improvement that is useful beyond DevMemory.
- A reliability improvement such as clearer error handling or
  idempotency, if the upstream maintainers agree it belongs there.

Open an issue or discussion before a substantial change. Follow the
repository's contribution process and coding conventions. Do not create
a superficial PR solely to claim a contribution. If an upstream PR is
not merged before the deadline, accurately report its status and link
the issue/PR; do not imply acceptance.

## 40. Challenge-focused delivery priorities

### P0 — Must work for a credible submission

- [ ] Deployed DevMemory web application.
- [ ] Two distinct developer accounts.
- [ ] One shared project with server-enforced membership.
- [ ] One supported MCP coding-agent integration for each developer.
- [ ] Shared knowledge capture and retrieval across fresh sessions.
- [ ] Real Irys read/write or state synchronisation demonstrated.
- [ ] GitHub event ingestion for at least one meaningful change.
- [ ] Provenance and knowledge lifecycle visible in the UI.
- [ ] Cross-project/tenant access denial tested.
- [ ] Public source repository and reproducible setup guide.
- [ ] Recorded end-to-end demo.

### P1 — High-value differentiators

- [ ] Correlate agent-reported implementation with GitHub evidence.
- [ ] Detect and display potentially stale API contracts.
- [ ] Show likely affected modules/tests with evidence and confidence.
- [ ] Retry and reconcile Irys sync after a simulated outage.
- [ ] Publish baseline-versus-DevMemory benchmark results.
- [ ] Submit a meaningful upstream issue, documentation change or PR.

### P2 — Only after P0 is stable

- [ ] Antigravity integration, after compatibility validation.
- [ ] Advanced graph visualisation.
- [ ] Vector/hybrid search and reranking.
- [ ] More repository providers.
- [ ] Additional reasoning/embedding launchpads.
- [ ] Enterprise SSO, billing and advanced administration.

## 41. Challenge submission checklist

### Product and engineering
- [ ] Explain the real engineering bottleneck and target user.
- [ ] Show architecture and why PostgreSQL and Irys have separate roles.
- [ ] Show actual Irys integration, not just an architecture diagram.
- [ ] Demonstrate two developers and two separate agent installations.
- [ ] Demonstrate repository evidence and stale knowledge review.
- [ ] Explain security boundaries and known limitations.

### Open source and experimentation
- [ ] Publish source code under a suitable licence.
- [ ] Include reproducible local setup and tests.
- [ ] Document upstream projects and code reused.
- [ ] Publish a benchmark methodology and actual results.
- [ ] Link genuine upstream issues, discussions or contributions.
- [ ] Keep a changelog of experiments, failures and design decisions.

### Submission integrity
- [ ] Verify the official challenge rules, deadline, deliverables and
  judging criteria from the event organiser.
- [ ] Do not claim unsupported integrations, performance gains,
  production readiness or upstream acceptance.
- [ ] Distinguish completed features from planned features.
- [ ] Disclose external services and any usage-dependent costs.
- [ ] Verify the exact Irys persistence, privacy, retention and pricing
  model used in the demo.

## 42. Challenge-aligned pitch

"AI coding agents are becoming part of everyday software development,
but a team's engineering knowledge is still fragmented across
individual developers, private agent sessions and repository history.
DevMemory builds a shared intelligence layer for those teams. Different
developers can use different supported coding agents and retrieve the
same permission-aware project knowledge. Agents capture implementation
intent; GitHub independently provides evidence of what changed. When
code changes may invalidate an API contract or engineering decision,
DevMemory surfaces that knowledge for review with traceable evidence.
Irys provides the persistent agent-state integration, while DevMemory
adds the team, project, security and change-intelligence layer. We will
publish the implementation, measure it against simpler memory
workflows and contribute reusable improvements to the open-source
ecosystem."

## 43. Final challenge readiness gate

DevMemory is **architecturally aligned** with Challenge 02, but it is
not challenge-complete until the P0 evidence is implemented and
demonstrated.

The team should optimise for one reliable, measurable vertical slice
rather than a large list of unfinished integrations. A successful
submission proves that two developers, using separate supported coding
agents, can share secure project intelligence; that repository evidence
can update its freshness; and that the Irys integration genuinely
persists or synchronises the intended state in the selected deployment
mode.
