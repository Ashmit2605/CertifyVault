/**
 * React Native's Android networking has no default timeout, so a request to an
 * unreachable server never settles. This turns "never" into an error the
 * screen can show; it never reports success on its own.
 */
export function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}
