import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  MedicationForm,
  MedicationRoute,
} from '../../medications/entities/medication.entity';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

// One line. With medicationId the name and form come from the catalogue;
// without it the doctor typed the drug (medicationName required).
export class PrescriptionItemDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  medicationId?: string;

  @ApiPropertyOptional({ example: 'Amoxicillin' })
  @ValidateIf((o: PrescriptionItemDto) => !o.medicationId)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  medicationName?: string;

  @ApiPropertyOptional({ enum: MedicationForm })
  @IsOptional()
  @IsEnum(MedicationForm)
  form?: MedicationForm;

  @ApiProperty({ example: '500 mg' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  dosage: string;

  @ApiProperty({ example: '3 times a day after meals' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  frequency: string;

  @ApiPropertyOptional({ enum: MedicationRoute, default: MedicationRoute.ORAL })
  @IsOptional()
  @IsEnum(MedicationRoute)
  route?: MedicationRoute;

  @ApiProperty({ minimum: 1, maximum: 365, example: 7 })
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  instructions?: string | null;
}

// POST /encounters/:id/prescriptions (DOC 6.4)
export class CreatePrescriptionDto {
  @ApiProperty({ type: [PrescriptionItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemDto)
  items: PrescriptionItemDto[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  // Resend after the 422 ALLERGY_WARNING: the doctor confirmed it
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  // the raw value: implicit conversion would turn "false" into true
  @Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  )
  @IsBoolean()
  acknowledgeAllergyWarning?: boolean;
}
