import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiResourceDoc } from '../interfaces/i-api-call-doc.js';
import { referToAnswer } from './api-answer-schemas.constant.js';

/** The call that examines the server (F50, D264): that of `ApiDoctorService`. */
export const apiDoctorDocs: IApiResourceDoc = {
  name: 'The server itself',
  text: 'Whether everything around the page is in order: its settings, stores, addresses, proxies and clock.',
  calls: [
    {
      ...{ id: 'runDoctor', method: 'get', path: '/doctor', scope: RouteScope.admin },
      title: 'Check the server',
      text: 'Does what `stainlex status doctor` does, and changes nothing on your page. To test the stores it writes a small file to each and deletes it. The answer names your hosts and stores, and can take up to 20 seconds. Statuspage has no such call.',
      answer: {
        ...{ status: 200, text: 'What every check found.' },
        schema: referToAnswer('DoctorReport'),
      },
    },
  ],
};
