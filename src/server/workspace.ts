export interface WorkspaceFileSummary {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
}

async function googleFetch(url: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google API error (${res.status}): ${errText.slice(0, 220)}`);
  }
  return res.json();
}

export async function listDriveFiles(
  token: string,
  query = '',
  pageSize = 20,
): Promise<WorkspaceFileSummary[]> {
  const qParts = ['trashed = false'];
  if (query.trim()) {
    const escaped = query.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: String(pageSize),
    fields: 'files(id,name,mimeType,webViewLink,modifiedTime)',
    orderBy: 'modifiedTime desc',
  });
  const data = (await googleFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    token,
  )) as { files?: WorkspaceFileSummary[] };
  return data.files ?? [];
}

export async function readDriveFileContent(
  token: string,
  fileId: string,
  mimeType?: string,
): Promise<{ content: string; name: string; mimeType: string }> {
  const meta = (await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType`,
    token,
  )) as { id: string; name: string; mimeType: string };

  const effectiveMime = mimeType || meta.mimeType;

  if (effectiveMime === 'application/vnd.google-apps.document') {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const content = await res.text();
    return { content, name: meta.name, mimeType: effectiveMime };
  }

  if (effectiveMime === 'application/vnd.google-apps.spreadsheet') {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/csv`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const content = await res.text();
    return { content, name: meta.name, mimeType: effectiveMime };
  }

  if (effectiveMime === 'application/vnd.google-apps.presentation') {
    const pres = (await googleFetch(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(fileId)}`,
      token,
    )) as { title?: string; slides?: Array<{ pageElements?: unknown[] }> };
    return {
      content: JSON.stringify(pres, null, 2).slice(0, 8000),
      name: meta.name,
      mimeType: effectiveMime,
    };
  }

  // Raw file or PDF
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) {
    throw new Error(`تعذر قراءة محتوى الملف (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  if (effectiveMime === 'application/pdf') {
    return {
      content: Buffer.from(buf).toString('base64'),
      name: meta.name,
      mimeType: 'application/pdf',
    };
  }
  return {
    content: Buffer.from(buf).toString('utf8').slice(0, 12000),
    name: meta.name,
    mimeType: effectiveMime,
  };
}

export async function createDriveFolder(
  token: string,
  folderName: string,
): Promise<{ id: string; name: string; webViewLink: string }> {
  const data = (await googleFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    },
  )) as { id: string; name: string; webViewLink?: string };

  return {
    id: data.id,
    name: data.name,
    webViewLink: data.webViewLink || `https://drive.google.com/drive/folders/${data.id}`,
  };
}

export async function createGoogleDoc(
  token: string,
  title: string,
  bodyText: string,
): Promise<{ id: string; title: string; url: string }> {
  const doc = (await googleFetch('https://docs.googleapis.com/v1/documents', token, {
    method: 'POST',
    body: JSON.stringify({ title }),
  })) as { documentId: string; title: string };

  if (bodyText.trim()) {
    await googleFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(doc.documentId)}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: bodyText,
              },
            },
          ],
        }),
      },
    );
  }

  return {
    id: doc.documentId,
    title: doc.title,
    url: `https://docs.google.com/document/d/${doc.documentId}/edit`,
  };
}

export async function createGoogleSheet(
  token: string,
  title: string,
  rows: string[][],
): Promise<{ id: string; title: string; url: string }> {
  const sheet = (await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
    }),
  })) as {
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const firstTabName = sheet.sheets?.[0]?.properties?.title || 'Sheet1';
  if (rows.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheet.spreadsheetId)}/values/${encodeURIComponent(firstTabName)}!A1:append?valueInputOption=USER_ENTERED`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ values: rows }),
      },
    );
  }

  return {
    id: sheet.spreadsheetId,
    title: sheet.properties?.title || title,
    url: `https://docs.google.com/spreadsheets/d/${sheet.spreadsheetId}/edit`,
  };
}

export async function createGoogleSlides(
  token: string,
  title: string,
  slidesData: Array<{ heading: string; bullets: string[] }>,
): Promise<{ id: string; title: string; url: string }> {
  const pres = (await googleFetch('https://slides.googleapis.com/v1/presentations', token, {
    method: 'POST',
    body: JSON.stringify({ title }),
  })) as {
    presentationId: string;
    title: string;
    slides?: Array<{
      objectId: string;
      pageElements?: Array<{
        objectId: string;
        shape?: { placeholder?: { type?: string } };
      }>;
    }>;
  };

  const requests: Array<Record<string, unknown>> = [];

  // Populate title slide if present
  const firstSlide = pres.slides?.[0];
  if (firstSlide) {
    const titleBox = firstSlide.pageElements?.find(
      (el) => el.shape?.placeholder?.type === 'CENTERED_TITLE' || el.shape?.placeholder?.type === 'TITLE',
    );
    const subBox = firstSlide.pageElements?.find(
      (el) => el.shape?.placeholder?.type === 'SUBTITLE',
    );
    if (titleBox) {
      requests.push({
        insertText: { objectId: titleBox.objectId, text: title },
      });
    }
    if (subBox) {
      requests.push({
        insertText: { objectId: subBox.objectId, text: 'CalSync — Executive AI Presentation' },
      });
    }
  }

  // Add content slides
  slidesData.slice(0, 8).forEach((s, idx) => {
    const slideId = `cs_slide_${idx + 1}`;
    const titleId = `cs_title_${idx + 1}`;
    const bodyId = `cs_body_${idx + 1}`;
    requests.push({
      createSlide: {
        objectId: slideId,
        insertionIndex: idx + 1,
        slideLayoutReference: { predefinedLayout: 'TITLE_AND_BODY' },
        placeholderIdMappings: [
          { layoutPlaceholder: { type: 'TITLE', index: 0 }, objectId: titleId },
          { layoutPlaceholder: { type: 'BODY', index: 0 }, objectId: bodyId },
        ],
      },
    });
    requests.push({
      insertText: { objectId: titleId, text: s.heading },
    });
    requests.push({
      insertText: {
        objectId: bodyId,
        text: s.bullets.map((b) => `• ${b}`).join('\n'),
      },
    });
  });

  if (requests.length > 0) {
    await googleFetch(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(pres.presentationId)}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      },
    );
  }

  return {
    id: pres.presentationId,
    title: pres.title || title,
    url: `https://docs.google.com/presentation/d/${pres.presentationId}/edit`,
  };
}

export async function createGoogleMeetSpace(
  token: string,
  title: string,
  scheduledAtIso?: string,
  invitees: string[] = [],
): Promise<{
  meetingUri: string;
  spaceName: string;
  calendarEventId?: string;
}> {
  const space = (await googleFetch('https://meet.googleapis.com/v2/spaces', token, {
    method: 'POST',
    body: JSON.stringify({}),
  })) as { name: string; meetingUri: string };

  let calendarEventId: string | undefined;
  if (scheduledAtIso) {
    const start = new Date(scheduledAtIso);
    const end = new Date(start.getTime() + 45 * 60 * 1000);
    const event = (await googleFetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          summary: title,
          description: `CalSync Meeting Room: ${space.meetingUri}`,
          location: space.meetingUri,
          start: { dateTime: start.toISOString() },
          end: { dateTime: end.toISOString() },
          attendees: invitees.filter((e) => e.includes('@')).map((email) => ({ email })),
        }),
      },
    )) as { id?: string };
    calendarEventId = event.id;
  }

  return {
    meetingUri: space.meetingUri,
    spaceName: space.name,
    calendarEventId,
  };
}

export async function fetchMeetConferenceRecords(token: string, spaceName: string) {
  const params = new URLSearchParams({
    filter: `space.name="${spaceName}"`,
  });
  const records = (await googleFetch(
    `https://meet.googleapis.com/v2/conferenceRecords?${params.toString()}`,
    token,
  )) as { conferenceRecords?: Array<{ name: string; startTime?: string; endTime?: string }> };

  const latest = records.conferenceRecords?.[0];
  if (!latest) return { records: [], transcriptText: '' };

  let transcriptText = '';
  try {
    const transcripts = (await googleFetch(
      `https://meet.googleapis.com/v2/${latest.name}/transcripts`,
      token,
    )) as { transcripts?: Array<{ name: string; docsDestination?: { document?: string } }> };
    const docId = transcripts.transcripts?.[0]?.docsDestination?.document;
    if (docId) {
      const doc = await readDriveFileContent(token, docId, 'application/vnd.google-apps.document');
      transcriptText = doc.content;
    }
  } catch {
    // Transcripts require Meet recording/transcription permissions on the host's account
  }

  return {
    records: records.conferenceRecords ?? [],
    transcriptText,
  };
}

export async function listCalendarEvents(token: string) {
  const now = new Date().toISOString();
  const params = new URLSearchParams({
    timeMin: now,
    maxResults: '12',
    singleEvents: 'true',
    orderBy: 'startTime',
  });
  const data = (await googleFetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    token,
  )) as { items?: Array<{ id: string; summary?: string; start?: { dateTime?: string; date?: string }; htmlLink?: string; hangoutLink?: string }> };
  return data.items ?? [];
}

export async function listGmailMessages(token: string, maxResults = 8) {
  const list = (await googleFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`,
    token,
  )) as { messages?: Array<{ id: string }> };

  const items = await Promise.all(
    (list.messages ?? []).slice(0, maxResults).map(async (m) => {
      const msg = (await googleFetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        token,
      )) as {
        id: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      };
      const hdrs = msg.payload?.headers ?? [];
      return {
        id: msg.id,
        subject: hdrs.find((h) => h.name === 'Subject')?.value || '(بدون عنوان)',
        from: hdrs.find((h) => h.name === 'From')?.value || '',
        date: hdrs.find((h) => h.name === 'Date')?.value || '',
        snippet: msg.snippet || '',
      };
    }),
  );
  return items;
}

export async function createGmailDraft(
  token: string,
  to: string,
  subject: string,
  body: string,
) {
  const rawMessage = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');

  const encoded = Buffer.from(rawMessage)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', token, {
    method: 'POST',
    body: JSON.stringify({ message: { raw: encoded } }),
  });
}

export async function sendGmailMessage(
  token: string,
  to: string,
  subject: string,
  body: string,
) {
  const rawMessage = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');

  const encoded = Buffer.from(rawMessage)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', token, {
    method: 'POST',
    body: JSON.stringify({ raw: encoded }),
  });
}

export async function listGoogleTasks(token: string) {
  const data = (await googleFetch(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks?maxResults=20',
    token,
  )) as { items?: Array<{ id: string; title: string; status: string; due?: string; notes?: string }> };
  return data.items ?? [];
}

export async function createGoogleTask(token: string, title: string, notes?: string) {
  return googleFetch('https://tasks.googleapis.com/tasks/v1/lists/@default/tasks', token, {
    method: 'POST',
    body: JSON.stringify({ title, notes }),
  });
}

export async function listGoogleContacts(token: string) {
  const data = (await googleFetch(
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses&pageSize=20',
    token,
  )) as {
    connections?: Array<{
      names?: Array<{ displayName?: string }>;
      emailAddresses?: Array<{ value?: string }>;
    }>;
  };
  return (data.connections ?? [])
    .map((c) => ({
      name: c.names?.[0]?.displayName || '',
      email: c.emailAddresses?.[0]?.value || '',
    }))
    .filter((c) => c.email);
}
