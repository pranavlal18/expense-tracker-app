export const requestPermissionsAsync = jest.fn(async () => ({ status: 'granted' }));
export const getPermissionsAsync = jest.fn(async () => ({ status: 'granted' }));
export const getContactsAsync = jest.fn(async () => ({ data: [] }));
export const Fields = {
  ID: 'id',
  Name: 'name',
  FirstName: 'firstName',
  LastName: 'lastName',
  PhoneNumbers: 'phoneNumbers',
  Emails: 'emails',
};
export default {
  requestPermissionsAsync,
  getPermissionsAsync,
  getContactsAsync,
  Fields,
};
