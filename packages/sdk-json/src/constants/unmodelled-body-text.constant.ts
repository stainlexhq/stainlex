import { UnmodelledShapeKind } from '@stainlex/sdk-model';

/** What the HTTP pages say of a request body the SDK model cannot describe, so no reader takes it for none (P1). */
export const unmodelledBodyTexts: Readonly<Record<UnmodelledShapeKind, string>> = {
  [UnmodelledShapeKind.jsonBodyWithoutFields]:
    'This call takes a request body that stainlex cannot describe yet, so its fields are not listed here.',
  [UnmodelledShapeKind.fileInDeclaredModel]:
    'This body holds a file inside a model, which stainlex cannot describe yet: the file is listed as a string.',
};
