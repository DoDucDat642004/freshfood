import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import { ChatService } from './chat.service';

describe('ChatService', () => {
  let service: ChatService;
  const post = jest.fn();

  beforeEach(async () => {
    post.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        { provide: HttpService, useValue: { post } },
      ],
    }).compile();

    service = module.get<ChatService>(ChatService);
  });

  it('returns AI service response payload when upstream succeeds', async () => {
    post.mockReturnValue(of({ data: { answer: 'Fresh apples in stock' } }));
    const result = await service.chatWithAI('Do you have apples?');
    expect(post).toHaveBeenCalledWith('http://localhost:8000/chat', {
      question: 'Do you have apples?',
    });
    expect(result).toEqual({ answer: 'Fresh apples in stock' });
  });

  it('returns fallback maintenance message when upstream fails', async () => {
    post.mockReturnValue(throwError(() => new Error('ECONNREFUSED')));
    const result = await service.chatWithAI('Hello');
    expect(result.answer).toContain('bảo trì');
  });
});
