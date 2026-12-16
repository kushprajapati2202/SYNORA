import { GitHubApiProvider } from "./github.js";
import { DEFAULT_GITLAB_URL, GitLabApiProvider, gitlabAllowedHosts, normalizeGitlabUrl } from "./gitlab.js";
import { LocalGitProvider, type RepoProvider } from "./repo-provider.js";
import { repoAad, type CredentialVault } from "./vault.js";

/** The repository columns needed to pick a provider and its credentials. */
export interface RepositoryCredentials {
  id: string;
  provider: string;
  fullName: string;
  repoExternalId: string;
  installationExternalId: string | null;
  apiBaseUrl: string | null;
  localPath: string | null;
  accessTokenEnc: string | null;
}

export type ProviderResolver = (repo: RepositoryCredentials) => RepoProvider | null;

export interface ProviderConfig {
  vault: CredentialVault | null;
  /** Server-level GitHub access: GitHub App (multi-tenant) or a PAT (single team / development). */
  github: GitHubApiProvider | null;
  /** Server-level GitLab token, used only for repositories without their own token (single team / development). */
  gitlabToken?: string | null;
  gitlabDefaultUrl?: string;
  gitlabAllowedHosts?: string[];
  fetchImpl?: typeof fetch;
}

export function providerConfigFromEnv(vault: CredentialVault | null, env: NodeJS.ProcessEnv = process.env): ProviderConfig {
  return {
    vault,
    github: GitHubApiProvider.fromEnv(),
    gitlabToken: env.GITLAB_TOKEN || null,
    gitlabDefaultUrl: env.GITLAB_URL || DEFAULT_GITLAB_URL,
    gitlabAllowedHosts: gitlabAllowedHosts(env),
  };
}

/**
 * Resolution order for each repository:
 *  1. a local clone (development only, gated at connect time);
 *  2. the repository's own encrypted access token;
 *  3. the server-level credentials for its host;
 *  otherwise null → analysis falls back to webhook metadata only.
 */
export function createProviderResolver(cfg: ProviderConfig): ProviderResolver {
  const allowed = cfg.gitlabAllowedHosts ?? ["gitlab.com"];
  return (repo) => {
    if (repo.localPath) return new LocalGitProvider();
    const token = cfg.vault?.tryDecrypt(repo.accessTokenEnc, repoAad(repo.id, "access_token")) ?? null;
    if (repo.provider === "gitlab") {
      const t = token ?? cfg.gitlabToken ?? null;
      if (!t) return null;
      // Re-check the allowlist at use time: the operator may have narrowed it since the repository was connected.
      const baseUrl = normalizeGitlabUrl(repo.apiBaseUrl ?? cfg.gitlabDefaultUrl ?? DEFAULT_GITLAB_URL, allowed);
      return new GitLabApiProvider({ baseUrl, token: t, fetchImpl: cfg.fetchImpl });
    }
    if (repo.provider === "github") return token ? new GitHubApiProvider({ pat: token }) : cfg.github;
    return null;
  };
}
