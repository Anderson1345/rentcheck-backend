import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  EstadoContrato,
  MedioAceptacionPolitica,
  Prisma,
  PropositoCodigoCorreo,
  RolSolicitante,
} from '@prisma/client';
import { normalizarCorreo } from '../common/utils/normalizar-correo';
import * as bcrypt from 'bcrypt';
import { CodigoCorreoService } from '../correo/codigo-correo.service';
import { CorreoService } from '../correo/correo.service';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { firmarFotoOpcional } from '../common/foto-perfil';
import {
  exigirVersionVigente,
  registrarAceptacion,
  requiereAceptarPolitica,
  SELECT_ACEPTACION_VIGENTE,
} from '../legal/aceptacion-politica';
import { PrismaService } from '../prisma/prisma.service';
import { errorCodigoNoValido } from '../contrato/codigo-no-valido.exception';
import { IntentosCodigoService } from '../contrato/intentos-codigo.service';
import { VinculacionContratoService } from '../contrato/vinculacion-contrato.service';
import { COSTO_BCRYPT } from './contrasena.util';
import type { AceptaPoliticaOpcionalDto } from './dto/acepta-politica.dto';
import { CompletarRegistroInquilinoDto } from './dto/completar-registro-inquilino.dto';
import { LoginArrendadorDto } from './dto/login-arrendador.dto';
import { LoginInquilinoDto } from './dto/login-inquilino.dto';
import { RegistroInquilinoDto } from './dto/registro-inquilino.dto';
import { RegistroArrendadorDto } from './dto/registro-arrendador.dto';
import { RespuestaValidarCodigoDto } from './dto/respuesta-validar-codigo.dto';
import { ValidarCodigoAccesoDto } from './dto/validar-codigo-acceso.dto';

const MENSAJE_INICIA_SESION =
  'Inicia sesión y agrega este código desde la app.';

/** Mismo texto (y mismo 409) para arrendador e inquilino, sin distinguir tabla. */
const MENSAJE_REGISTRO_NO_COMPLETADO =
  'No fue posible completar el registro con esos datos. Si ya tienes cuenta, inicia sesión.';

/** La app publicada no la manda. Si viene, tiene que ser la vigente. */
function vieneLaPolitica(dto: AceptaPoliticaOpcionalDto): boolean {
  if (dto.politica_version === undefined) return false;
  exigirVersionVigente(dto.politica_version);
  return true;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly correoService: CorreoService,
    private readonly codigosCorreo: CodigoCorreoService,
    private readonly jwtService: JwtService,
    private readonly vinculacion: VinculacionContratoService,
    private readonly intentos: IntentosCodigoService,
  ) {}

  /** ¿El correo (ya normalizado) está en Arrendador o en Inquilino? */
  private async correoYaRegistrado(
    cliente: Pick<Prisma.TransactionClient, 'arrendador' | 'inquilino'>,
    correo: string,
    excluirInquilinoId?: string,
  ): Promise<boolean> {
    const [arrendador, inquilino] = await Promise.all([
      cliente.arrendador.findUnique({
        where: { correo },
        select: { id: true },
      }),
      cliente.inquilino.findUnique({ where: { correo }, select: { id: true } }),
    ]);
    return (
      arrendador !== null ||
      (inquilino !== null && inquilino.id !== excluirInquilinoId)
    );
  }

  async registrarArrendador(dto: RegistroArrendadorDto) {
    const aceptaPolitica = vieneLaPolitica(dto);
    const correo = normalizarCorreo(dto.correo);
    // Se verifican las dos tablas; el mensaje no dice en cuál está.
    if (await this.correoYaRegistrado(this.prisma, correo)) {
      throw new ConflictException(MENSAJE_REGISTRO_NO_COMPLETADO);
    }

    const contrasena_hash = await bcrypt.hash(dto.contrasena, COSTO_BCRYPT);
    try {
      const arrendador = await this.prisma.$transaction(async (tx) => {
        const { id } = await tx.arrendador.create({
          data: {
            nombre: dto.nombre,
            correo,
            telefono: dto.telefono,
            contrasena_hash,
          },
          select: { id: true },
        });
        if (aceptaPolitica) {
          await registrarAceptacion(
            tx,
            { rol: RolSolicitante.ARRENDADOR, id },
            MedioAceptacionPolitica.REGISTRO,
          );
        }
        return tx.arrendador.findUniqueOrThrow({
          where: { id },
          include: { aceptaciones: SELECT_ACEPTACION_VIGENTE },
        });
      });
      // Con un proveedor de correo: sin token hasta verificar el correo.
      if (this.correoService.correoDisponible()) {
        return await this.pedirVerificacion(correo);
      }
      return await this.crearRespuestaAutenticacion(arrendador);
    } catch (error) {
      // Carrera: otro registro con el mismo correo entre la verificación y la escritura.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(MENSAJE_REGISTRO_NO_COMPLETADO);
      }
      throw error;
    }
  }

  /**
   * Cuenta libre de quien vive en arriendo (BK1 F5): sin cédula ni código. Con proveedor de correo, un correo que ya
   * tiene cuenta recibe la MISMA respuesta que uno nuevo, y a su dueño se le avisa por correo. Sin proveedor la
   * respuesta trae la sesión, así que un correo repetido solo puede dar el 409 de siempre.
   */
  async registrarInquilino(dto: RegistroInquilinoDto) {
    exigirVersionVigente(dto.politica_version);
    const { correo } = dto;
    const contrasena_hash = await bcrypt.hash(dto.contrasena, COSTO_BCRYPT);
    if (await this.correoYaRegistrado(this.prisma, correo)) {
      return this.responderCorreoRepetido(correo);
    }
    try {
      const inquilino = await this.prisma.$transaction(async (tx) => {
        const { id } = await tx.inquilino.create({
          data: {
            nombre: dto.nombre,
            correo,
            telefono: dto.telefono ?? null,
            contrasena_hash,
          },
          select: { id: true },
        });
        await registrarAceptacion(
          tx,
          { rol: RolSolicitante.INQUILINO, id },
          MedioAceptacionPolitica.REGISTRO,
        );
        return tx.inquilino.findUniqueOrThrow({
          where: { id },
          include: { aceptaciones: SELECT_ACEPTACION_VIGENTE },
        });
      });
      if (this.correoService.correoDisponible()) {
        return await this.pedirVerificacion(correo);
      }
      return this.crearRespuestaAutenticacionInquilino(inquilino);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.responderCorreoRepetido(correo);
      }
      throw error;
    }
  }

  private async responderCorreoRepetido(correo: string) {
    if (!this.correoService.correoDisponible()) {
      throw new ConflictException(MENSAJE_REGISTRO_NO_COMPLETADO);
    }
    await this.codigosCorreo.emitir(
      correo,
      PropositoCodigoCorreo.YA_TIENE_CUENTA,
    );
    return { requiere_verificacion: true as const, correo };
  }

  async iniciarSesionArrendador(dto: LoginArrendadorDto) {
    const arrendador = await this.prisma.arrendador.findUnique({
      where: { correo: normalizarCorreo(dto.correo) },
      include: { aceptaciones: SELECT_ACEPTACION_VIGENTE },
    });

    if (!arrendador) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    const contrasenaCoincide = await bcrypt.compare(
      dto.contrasena,
      arrendador.contrasena_hash,
    );

    if (!contrasenaCoincide) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    this.exigirCorreoVerificado(arrendador.correo_verificado_en);
    return this.crearRespuestaAutenticacion(arrendador);
  }

  /**
   * Con un proveedor de correo, una cuenta sin verificar no inicia sesión
   * (la contraseña ya se validó: las credenciales malas siguen dando el 401
   * genérico). Sin proveedor no se exige nada.
   */
  private exigirCorreoVerificado(verificadoEn: Date | null): void {
    if (this.correoService.correoDisponible() && verificadoEn === null) {
      throw new ForbiddenException({
        codigo: 'CORREO_NO_VERIFICADO',
        mensaje:
          'Verifica tu correo con el código que te enviamos antes de iniciar sesión.',
      });
    }
  }

  /** Envía el código de verificación (nunca falla) y responde sin token. */
  private async pedirVerificacion(correo: string) {
    await this.codigosCorreo.emitir(correo, PropositoCodigoCorreo.VERIFICACION);
    return { requiere_verificacion: true as const, correo };
  }

  /**
   * Código utilizable para vincular: existe, su contrato no está CANCELADO y
   * todavía no se usó (`vinculado_en` nulo). Cualquier otro caso recibe la
   * misma respuesta, sin distinguir causas. Un contrato PROGRAMADO sí vincula.
   */
  private codigoUtilizable(
    codigoAcceso: {
      expira_en: Date;
      contrato: { estado: EstadoContrato; vinculado_en: Date | null };
    } | null,
  ): boolean {
    return (
      codigoAcceso !== null &&
      codigoAcceso.expira_en.getTime() > Date.now() &&
      codigoAcceso.contrato.estado !== EstadoContrato.CANCELADO &&
      codigoAcceso.contrato.vinculado_en === null
    );
  }

  private tieneCuenta(inquilino: {
    correo: string | null;
    contrasena_hash: string | null;
  }): boolean {
    return inquilino.correo !== null && inquilino.contrasena_hash !== null;
  }

  validarCodigoAccesoInquilino(
    dto: ValidarCodigoAccesoDto,
    ip: string,
  ): Promise<RespuestaValidarCodigoDto> {
    return this.intentos.ejecutar(ip, () => this.validarSinBloqueo(dto));
  }

  private async validarSinBloqueo(
    dto: ValidarCodigoAccesoDto,
  ): Promise<RespuestaValidarCodigoDto> {
    const codigoAcceso = await this.prisma.codigoAcceso.findUnique({
      where: { codigo: dto.codigo },
      select: {
        expira_en: true,
        inquilino: { select: { correo: true, contrasena_hash: true } },
        contrato: {
          select: {
            estado: true,
            vinculado_en: true,
            // Lo que escribió el arrendador, nunca el nombre global.
            inquilino_nombre: true,
          },
        },
        unidad: {
          select: { nombre: true, inmueble: { select: { direccion: true } } },
        },
      },
    });

    if (!codigoAcceso || !this.codigoUtilizable(codigoAcceso)) {
      throw errorCodigoNoValido();
    }

    if (this.tieneCuenta(codigoAcceso.inquilino)) {
      return {
        requiere_inicio_sesion: true,
        mensaje: MENSAJE_INICIA_SESION,
      };
    }

    return {
      requiere_inicio_sesion: false,
      nombreInquilino: codigoAcceso.contrato.inquilino_nombre,
      nombreUnidad: codigoAcceso.unidad.nombre,
      direccionInmueble: codigoAcceso.unidad.inmueble.direccion,
      mensaje: 'Puede continuar completando su registro.',
    };
  }

  /**
   * Crea la cuenta y vincula el contrato en UNA transacción: si algo falla
   * no queda cuenta ni vínculo. Un código no se puede usar dos veces.
   */
  completarRegistroInquilino(dto: CompletarRegistroInquilinoDto, ip: string) {
    return this.intentos.ejecutar(ip, () => this.completarSinBloqueo(dto));
  }

  private async completarSinBloqueo(dto: CompletarRegistroInquilinoDto) {
    const aceptaPolitica = vieneLaPolitica(dto);
    const correo = normalizarCorreo(dto.correo);
    const contrasena_hash = await bcrypt.hash(dto.contrasena, COSTO_BCRYPT);

    const inquilino = await this.prisma.$transaction(async (tx) => {
      const codigoAcceso = await tx.codigoAcceso.findUnique({
        where: { codigo: dto.codigo },
        select: {
          contrato_id: true,
          expira_en: true,
          inquilino: {
            select: {
              id: true,
              correo: true,
              contrasena_hash: true,
              baja_en: true,
            },
          },
          contrato: {
            select: {
              estado: true,
              vinculado_en: true,
              inquilino_nombre: true,
              inquilino_telefono: true,
            },
          },
        },
      });

      if (!codigoAcceso || !this.codigoUtilizable(codigoAcceso)) {
        throw errorCodigoNoValido();
      }
      if (this.tieneCuenta(codigoAcceso.inquilino)) {
        throw new ConflictException({
          codigo: 'REQUIERE_INICIO_SESION',
          mensaje: MENSAJE_INICIA_SESION,
        });
      }

      // Las dos tablas, con un mensaje que no revela dónde existe el correo.
      if (
        await this.correoYaRegistrado(tx, correo, codigoAcceso.inquilino.id)
      ) {
        throw new ConflictException(MENSAJE_REGISTRO_NO_COMPLETADO);
      }

      const inquilinoId = await this.identidadParaRegistrar(tx, codigoAcceso);

      // Escritura condicionada: dos registros simultáneos con el mismo código
      // no pueden crear la cuenta dos veces.
      const cuenta = await tx.inquilino.updateMany({
        where: {
          id: inquilinoId,
          correo: null,
          contrasena_hash: null,
        },
        data: { correo, contrasena_hash },
      });
      if (cuenta.count === 0) {
        throw new ConflictException({
          codigo: 'REQUIERE_INICIO_SESION',
          mensaje: MENSAJE_INICIA_SESION,
        });
      }

      const vinculado = await this.vinculacion.vincularEnTransaccion(
        tx,
        codigoAcceso.contrato_id,
        inquilinoId,
      );
      if (!vinculado) {
        throw errorCodigoNoValido();
      }
      if (aceptaPolitica) {
        await registrarAceptacion(
          tx,
          { rol: RolSolicitante.INQUILINO, id: inquilinoId },
          MedioAceptacionPolitica.REGISTRO,
        );
      }

      return tx.inquilino.findUniqueOrThrow({
        where: { id: inquilinoId },
        include: { aceptaciones: SELECT_ACEPTACION_VIGENTE },
      });
    });

    // La cuenta y la vinculación ya están confirmadas; el envío va fuera de la transacción.
    if (this.correoService.correoDisponible()) {
      return this.pedirVerificacion(correo);
    }
    return this.crearRespuestaAutenticacionInquilino(inquilino);
  }

  /**
   * La identidad del código, salvo que su cuenta se haya cerrado (BK1 F5): revivirla le daría a quien trae el código
   * los demás contratos de esa persona. Entonces se crea otra, con lo que dice este contrato, y solo pasa este.
   */
  private async identidadParaRegistrar(
    tx: Prisma.TransactionClient,
    codigo: {
      contrato_id: string;
      inquilino: { id: string; baja_en: Date | null };
      contrato: { inquilino_nombre: string; inquilino_telefono: string };
    },
  ): Promise<string> {
    if (codigo.inquilino.baja_en === null) {
      return codigo.inquilino.id;
    }
    const nueva = await tx.inquilino.create({
      data: {
        nombre: codigo.contrato.inquilino_nombre,
        telefono: codigo.contrato.inquilino_telefono,
      },
      select: { id: true },
    });
    await this.vinculacion.pasarALaCuenta(
      tx,
      codigo.contrato_id,
      codigo.inquilino.id,
      nueva.id,
    );
    return nueva.id;
  }

  async iniciarSesionInquilino(dto: LoginInquilinoDto) {
    const inquilino = await this.prisma.inquilino.findUnique({
      where: { correo: normalizarCorreo(dto.correo) },
      include: { aceptaciones: SELECT_ACEPTACION_VIGENTE },
    });

    if (!inquilino || !inquilino.contrasena_hash) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    const contrasenaCoincide = await bcrypt.compare(
      dto.contrasena,
      inquilino.contrasena_hash,
    );

    if (!contrasenaCoincide) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    this.exigirCorreoVerificado(inquilino.correo_verificado_en);
    return this.crearRespuestaAutenticacionInquilino(inquilino);
  }

  private async crearRespuestaAutenticacion(arrendador: {
    id: string;
    nombre: string;
    correo: string;
    telefono: string;
    foto_cedula_nit_url: string | null;
    creado_en: Date;
    aceptaciones: unknown[];
  }) {
    return {
      access_token: this.jwtService.sign({ id: arrendador.id }),
      arrendador: {
        id: arrendador.id,
        nombre: arrendador.nombre,
        correo: arrendador.correo,
        telefono: arrendador.telefono,
        // Nunca la ruta interna: URL firmada (null si no hay foto o falla la firma).
        foto_cedula_nit_url: await firmarFotoOpcional(
          this.almacenamiento,
          arrendador.foto_cedula_nit_url,
          `arrendadores/${arrendador.id}/`,
          this.logger,
        ),
        creado_en: arrendador.creado_en,
      },
      requiere_aceptar_politica: requiereAceptarPolitica(
        arrendador.aceptaciones,
      ),
    };
  }

  private crearRespuestaAutenticacionInquilino(inquilino: {
    id: string;
    nombre: string;
    correo: string | null;
    telefono: string | null;
    creado_en: Date;
    aceptaciones: unknown[];
  }) {
    return {
      access_token: this.jwtService.sign({ inquilinoId: inquilino.id }),
      inquilino: {
        id: inquilino.id,
        nombre: inquilino.nombre,
        correo: inquilino.correo,
        telefono: inquilino.telefono,
        creado_en: inquilino.creado_en,
      },
      requiere_aceptar_politica: requiereAceptarPolitica(
        inquilino.aceptaciones,
      ),
    };
  }
}
