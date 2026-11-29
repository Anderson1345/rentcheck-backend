import 'reflect-metadata';
import { Type, plainToInstance } from 'class-transformer';
import { IsDate, validateSync } from 'class-validator';
import { NoEsFechaFutura } from './validadores-fecha';

class FechaReportadaDto {
  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  fecha_reportada!: Date;
}

describe('NoEsFechaFutura', () => {
  afterEach(() => jest.useRealTimers());

  it.each([
    ['2026-11-26T19:30:00-05:00', '2026-11-27', false],
    ['2026-11-26T19:30:00-05:00', '2026-11-26', true],
    ['2026-11-27T00:30:00-05:00', '2026-11-27', true],
  ])('a las %s, fecha %s válida: %s', (ahora, fecha, valida) => {
    jest.useFakeTimers({ now: new Date(ahora) });
    const dto = plainToInstance(FechaReportadaDto, { fecha_reportada: fecha });
    expect(validateSync(dto)).toHaveLength(valida ? 0 : 1);
  });
});
