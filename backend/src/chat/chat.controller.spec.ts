import { Test, TestingModule } from '@nestjs/testing';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

describe('ChatController', () => {
  let controller: ChatController;
  const chatWithAI = jest.fn();

  beforeEach(async () => {
    chatWithAI.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [{ provide: ChatService, useValue: { chatWithAI } }],
    }).compile();

    controller = module.get<ChatController>(ChatController);
  });

  it('delegates chat message to ChatService.chatWithAI', async () => {
    chatWithAI.mockResolvedValue({ answer: 'ok' });
    const result = await controller.chat('hello');
    expect(chatWithAI).toHaveBeenCalledWith('hello');
    expect(result).toEqual({ answer: 'ok' });
  });
});
