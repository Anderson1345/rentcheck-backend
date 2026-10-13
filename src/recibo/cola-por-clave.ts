/**
 * Cola de tareas por clave: las tareas de una misma clave (p. ej. un arrendador) corren de a una, en orden
 * de llegada; las de claves distintas no se esperan. Una tarea que falla no detiene a la siguiente y su
 * error le llega a quien la pidió. No deja claves colgadas cuando termina todo. Es por proceso: con más de
 * una instancia, la unicidad de la base de datos sigue siendo quien decide.
 */
export class ColaPorClave {
  private readonly colas = new Map<string, Promise<void>>();

  /** Cuántas claves tienen trabajo pendiente (para las pruebas). */
  get claves(): number {
    return this.colas.size;
  }

  ejecutar<T>(clave: string, tarea: () => Promise<T>): Promise<T> {
    const anterior = this.colas.get(clave) ?? Promise.resolve();
    const actual = anterior.then(tarea);
    const cola = actual.then(
      () => undefined,
      () => undefined,
    );
    this.colas.set(clave, cola);
    void cola.then(() => {
      if (this.colas.get(clave) === cola) {
        this.colas.delete(clave);
      }
    });
    return actual;
  }
}
