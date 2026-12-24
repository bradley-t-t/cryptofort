/** One credential to hand the command, and the variable the command reads it from. */
export interface CredentialMapping {
  name: string;
  variable: string;
}

/** A parsed `cryptofort run` command line. */
export interface RunPlan {
  namespace: string;
  /** A file holding the vault's own configuration, read before the vault is opened. */
  envFile?: string;
  mappings: CredentialMapping[];
  command: string[];
}
