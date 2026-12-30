import { ShapeEvidence } from '@stainlex/writer-kit';

import { toPythonRefusalRow } from './python-target.constant.js';

/**
 * The Python refusal registry's rows for declared models and the types the writer annotates
 * (task 1312, design v1 §6.2): the model rules and the reasons the model, class and annotation
 * writers throw on.
 *
 * @remarks
 * The alias with a format (U-4) and the params twin of a `$shared` model (U-6) are `seen` since
 * task 1310's evidence table (`reference-sdks-v3.md`).
 */
export const pythonTypeRefusalRows = {
  composition: toPythonRefusalRow(
    'a composition',
    'models composed with allOf are not supported',
    ShapeEvidence.unsurveyed,
  ),
  additionalProperties: toPythonRefusalRow(
    'additional properties',
    'models with additional properties are not supported',
    ShapeEvidence.unsurveyed,
  ),
  dateFormat: toPythonRefusalRow(
    'a string of the date format',
    'strings of the date format inside a map or a union are not supported',
    ShapeEvidence.unseen,
  ),
  namingOverrideCategory: toPythonRefusalRow(
    'a python naming override of a category no pinned SDK shows',
    'this python naming override is not supported',
    ShapeEvidence.unseen,
  ),
  typeNameNotClass: toPythonRefusalRow(
    'a type name that is no Python class identifier',
    'a type name that is no Python class name is not supported',
    ShapeEvidence.notApplicable,
  ),
  keywordModelName: toPythonRefusalRow(
    'a Python keyword, whose renaming rule is UNCONFIRMED',
    'a model named like a Python keyword is not supported',
    ShapeEvidence.unseen,
  ),
  moduleNameTaken: toPythonRefusalRow(
    'a module name another type has (Python/DuplicateDeclaration)',
    'another type would be written to the same Python module',
    ShapeEvidence.unsurveyed,
  ),
  typesPackageModule: toPythonRefusalRow(
    'a module named like the types package beside it, which no pinned Python SDK shows',
    'a type module named like the types package beside it is not supported',
    ShapeEvidence.unseen,
  ),
  inlineResponseAlias: toPythonRefusalRow(
    'a method response alias of inline objects',
    'a response that is a list or map of inline objects is not supported',
    ShapeEvidence.unsurveyed,
  ),
  responseComposition: toPythonRefusalRow(
    'a response composing a model that is no written object model',
    'a response composing a model that is not an object is not supported',
    ShapeEvidence.unsurveyed,
  ),
  recursiveModel: toPythonRefusalRow(
    'a recursive model',
    'recursive models are not supported',
    ShapeEvidence.unsurveyed,
  ),
  fileInModel: toPythonRefusalRow(
    'a file in a model',
    'a file inside a model is not supported',
    ShapeEvidence.unsurveyed,
  ),
  excludedModel: toPythonRefusalRow(
    'a model excluded from Python',
    'it uses a model that is excluded from this SDK',
    ShapeEvidence.notApplicable,
  ),
  nullableListItems: toPythonRefusalRow(
    'a list param of nullable items',
    'a list parameter of nullable items is not supported',
    ShapeEvidence.unsurveyed,
  ),
  listItems: toPythonRefusalRow(
    'a list param of items no list head takes',
    'a list parameter of items of this type is not supported',
    ShapeEvidence.unsurveyed,
  ),
  inlineComposition: toPythonRefusalRow(
    'an inline composition',
    'an inline allOf composition is not supported',
    ShapeEvidence.unsurveyed,
  ),
  emptyObject: toPythonRefusalRow(
    'an object with no properties and no map',
    'an object with no properties is not supported',
    ShapeEvidence.unsurveyed,
  ),
  mapBesideProperties: toPythonRefusalRow(
    'an object with properties and a map, outside a params type',
    'an object with both properties and additional properties is not supported here',
    ShapeEvidence.unsurveyed,
  ),
  unnamedInlineObject: toPythonRefusalRow(
    'an inline object with no nested name',
    'an inline object with no name is not supported',
    ShapeEvidence.unsurveyed,
  ),
  constValue: toPythonRefusalRow(
    'an x-stainless-const value',
    'x-stainless-const values are not supported here',
    ShapeEvidence.unsurveyed,
  ),
  nestedTypeNameTaken: toPythonRefusalRow(
    'two nested types of one name',
    'two nested types with the same name are not supported',
    ShapeEvidence.unsurveyed,
  ),
  fieldName: toPythonRefusalRow(
    'a field name Python casing does not make an identifier',
    'a field name that does not become a Python identifier is not supported',
    ShapeEvidence.unsurveyed,
  ),
  aliasOnDiscriminatedUnion: toPythonRefusalRow(
    'an alias on a union with a discriminator',
    'a renamed field of a union with a discriminator is not supported',
    ShapeEvidence.unsurveyed,
  ),
  mapOfInlineObjects: toPythonRefusalRow(
    'an object with properties and a map of inline objects, whose alias would name a class declared after it',
    'an object with properties beside a map of inline objects is not supported',
    ShapeEvidence.unsurveyed,
  ),
  importedNameClash: toPythonRefusalRow(
    'one name imported from two modules, such as a $shared model beside its params twin, which no pinned SDK shows',
    'a module using a shared model and its request form together is not supported',
    ShapeEvidence.unseen,
  ),
  shadowedModule: toPythonRefusalRow(
    'a whole module beside a name of the same name imported from another module, which no pinned SDK shows',
    'a module import that a name of the same module would shadow is not supported',
    ShapeEvidence.unseen,
  ),
  selfName: toPythonRefusalRow(
    "the name self, which a generated method's first parameter already has",
    'a parameter named self is not supported',
    ShapeEvidence.unseen,
  ),
  memberName: toPythonRefusalRow(
    'the name of a member of the class it lands on',
    'its name is taken by a member the SDK already writes',
    ShapeEvidence.unseen,
  ),
  importedName: toPythonRefusalRow(
    'a name the generated modules import',
    'its name is taken by a name the SDK imports',
    ShapeEvidence.unseen,
  ),
  leadingUnderscore: toPythonRefusalRow(
    'a leading underscore, which private members take',
    'names with a leading underscore are not supported',
    ShapeEvidence.unseen,
  ),
  boundName: toPythonRefusalRow(
    'a name the generated code already binds for an imported helper or local',
    'its name is taken by a name the SDK already uses',
    ShapeEvidence.unseen,
  ),
  paramsModuleName: toPythonRefusalRow(
    'the name of its method params module',
    'its name is taken by the params module of its method',
    ShapeEvidence.unseen,
  ),
};
