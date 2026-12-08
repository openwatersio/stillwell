/** Preserve the user's error and recover the connection if the statement aborted a transaction. */
export async function queryWithRecovery<T>(
  connection: { query(sql: string): Promise<T> },
  sql: string,
  discard: () => void,
): Promise<T> {
  try {
    return await connection.query(sql);
  } catch (error) {
    try {
      await connection.query("SELECT 1");
    } catch {
      try {
        await connection.query("ROLLBACK");
        await connection.query("SELECT 1");
      } catch {
        discard();
      }
    }
    throw error;
  }
}
