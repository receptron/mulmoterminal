// Types for bin/server-launch.js. See that file for how the choice is made.
export interface ServerLaunch {
  /** True in a git checkout: the TypeScript source is run through tsx. */
  fromSource: boolean;
  /** Node options that must precede the script: tsx's loader from source, nothing for build/. */
  loaderArgs: string[];
  /** The file to run for a module under server/, e.g. `script("index")`. */
  script: (name: string) => string;
}

export declare function serverLaunch(pkgDir: string, hasFile: (file: string) => boolean): ServerLaunch;
