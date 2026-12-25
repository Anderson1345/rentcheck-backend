import { Module } from '@nestjs/common';
import { IntentosCodigoService } from './intentos-codigo.service';
import { VinculacionContratoService } from './vinculacion-contrato.service';

@Module({
  providers: [VinculacionContratoService, IntentosCodigoService],
  exports: [VinculacionContratoService, IntentosCodigoService],
})
export class VinculacionModule {}
